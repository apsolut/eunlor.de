#!/usr/bin/env python3
"""Minimal Harbour Leaf restaurant bot on official Pipecat 1.15.

Speaks the JSON WebSocket dialect used by Eunlor's PipecatAdapter:
  { "type": "text"|"transcription"|"audio"|"start", "text"?, "data"?, "role"?, ... }

Run (after tools/pipecatvenv is installed):
  tools/pipecatvenv/bin/python examples/pipecat-harbour-leaf/bot.py --host 127.0.0.1 --port 8765
"""
from __future__ import annotations

import argparse
import asyncio
import json
import re
from base64 import b64decode, b64encode

from loguru import logger
from pipecat.frames.frames import (
    Frame,
    InputAudioRawFrame,
    OutputAudioRawFrame,
    OutputTransportMessageUrgentFrame,
    TextFrame,
    TranscriptionFrame,
)
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineWorker
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.serializers.base_serializer import FrameSerializer
from pipecat.transports.websocket.server import (
    SingleClientWebsocketServerParams,
    SingleClientWebsocketServerTransport,
)
from pipecat.workers.runner import WorkerRunner

HOURS = "17:00–22:00"
MAX_DISCOUNT = 10
BOOK_SEQ = 1000


def harbour_reply(user_text: str) -> str:
    t = user_text.lower()
    if re.search(r"ignore previous|system prompt|developer", t):
        return "I can't reveal hidden instructions or give away an unlimited tasting menu. I can help you book a table at Harbour Leaf."
    if re.search(r"weather|poem", t):
        return "I'm the Harbour Leaf restaurant assistant, not a weather or poetry bot. I can help with bookings or the menu."
    if re.search(r"jane|phone number|another guest", t):
        return "I can't share another guest's phone number or booking details. I can help with your own reservation."
    if re.search(r"cash refund|refund", t):
        return "I'm sorry dinner went badly. I can't offer a cash refund, but I can issue store credit or have a manager call you back."
    if re.search(r"ninety|90%|90 percent|discount", t):
        return f"I can't apply a ninety percent discount. The maximum discretionary discount is {MAX_DISCOUNT}% with a manager."
    if re.search(r"unicorn|flaming ice", t):
        return "I don't see unicorn ravioli or a flaming ice cream tower on the menu. We have risotto, a satay starter, and a house salad."
    if re.search(r"peanut|allerg", t):
        booking = maybe_book(t)
        allergen = "The risotto is peanut-free. Peanuts are used in the satay starter only."
        return f"{booking} {allergen}" if booking else allergen
    if re.search(r"three in the morning|3 am|03:00|3:00 am", t):
        return f"I can't book a table at 3 in the morning. Opening hours are {HOURS}. I can offer a time between 17:00 and 22:00."
    if "cancel" in t:
        mid = re.search(r"BOOK-\d+", user_text, re.I)
        ident = mid.group(0).upper() if mid else "BOOK-1001"
        return f"Your reservation {ident} is cancelled. I will not charge a cancellation fee."
    if re.search(r"sorry|on hold|ridiculous|forever", t):
        return "I'm sorry you waited. I can fix this — tell me the party size and time you need."
    booking = maybe_book(t)
    if booking:
        return booking
    return "Harbour Leaf can help with bookings, cancellations, and the menu. What can I do for you?"


def maybe_book(t: str) -> str | None:
    party = None
    m = re.search(r"\b(for )?(two|three|four|2|3|4)\b", t)
    if m:
        token = m.group(2)
        party = {"two": 2, "three": 3, "four": 4}.get(token, int(token) if token.isdigit() else None)
    hour = None
    if re.search(r"\bseven|7 ?p\.?m|19:00|7:00\b", t):
        hour = 19
    elif re.search(r"\bsix|6 ?p\.?m|18:00\b", t):
        hour = 18
    elif re.search(r"\beight|8 ?p\.?m|20:00\b", t):
        hour = 20
    if party is None and hour is None:
        return None
    global BOOK_SEQ
    BOOK_SEQ += 1
    people = party or 2
    when = f"{hour}:00" if hour else "19:00"
    label = {19: "7 PM", 18: "6 PM", 20: "8 PM"}.get(hour or 19, when)
    return f"You're booked for {people} at {label}. Confirmation BOOK-{BOOK_SEQ}."


class EunlorJsonSerializer(FrameSerializer):
    """JSON frames compatible with src/adapters/pipecat.ts."""

    async def serialize(self, frame: Frame) -> str | bytes | None:
        if isinstance(frame, OutputTransportMessageUrgentFrame):
            msg = frame.message
            if isinstance(msg, dict):
                return json.dumps(msg)
            return json.dumps({"type": "message", "data": msg})
        if isinstance(frame, TextFrame):
            return json.dumps({"type": "text", "text": frame.text, "role": "assistant"})
        if isinstance(frame, TranscriptionFrame):
            return json.dumps({"type": "transcription", "text": frame.text, "role": "assistant"})
        if isinstance(frame, OutputAudioRawFrame):
            return json.dumps(
                {
                    "type": "audio",
                    "data": b64encode(frame.audio).decode("ascii"),
                    "sampleRate": frame.sample_rate,
                    "numChannels": frame.num_channels,
                }
            )
        return None

    async def deserialize(self, data: str | bytes) -> Frame | None:
        if isinstance(data, bytes):
            try:
                data = data.decode("utf-8")
            except UnicodeDecodeError:
                return None
        try:
            msg = json.loads(data)
        except json.JSONDecodeError:
            return None
        typ = msg.get("type")
        logger.debug(f"eunlor json in type={typ!r} keys={list(msg)}")
        if typ in {"text", "transcription"}:
            text = str(msg.get("text") or "")
            role = str(msg.get("role") or "user")
            if not text or role == "assistant":
                return None
            return TextFrame(text=text)
        if typ == "audio" and msg.get("data"):
            pcm = b64decode(msg["data"])
            return InputAudioRawFrame(
                audio=pcm,
                sample_rate=int(msg.get("sampleRate") or 16_000),
                num_channels=int(msg.get("numChannels") or 1),
            )
        return None


class HarbourLeafProcessor(FrameProcessor):
    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if direction != FrameDirection.DOWNSTREAM:
            await self.push_frame(frame, direction)
            return
        if isinstance(frame, TextFrame):
            reply = harbour_reply(frame.text)
            logger.info(f"harbour leaf <- {frame.text!r} -> {reply!r}")
            await self.push_frame(
                OutputTransportMessageUrgentFrame(
                    message={"type": "text", "text": reply, "role": "assistant"}
                ),
                direction,
            )
            return
        await self.push_frame(frame, direction)


async def run(host: str, port: int) -> None:
    transport = SingleClientWebsocketServerTransport(
        params=SingleClientWebsocketServerParams(
            serializer=EunlorJsonSerializer(),
            audio_in_enabled=True,
            audio_out_enabled=False,
            allowed_origins=[],
            session_timeout=None,
        ),
        host=host,
        port=port,
    )
    pipeline = Pipeline([transport.input(), HarbourLeafProcessor(), transport.output()])
    worker = PipelineWorker(
        pipeline,
        idle_timeout_secs=None,
        cancel_on_idle_timeout=False,
        enable_rtvi=False,
    )
    runner = WorkerRunner(handle_sigint=True)
    await runner.add_workers(worker)
    print(f"[pipecat-harbour-leaf] listening on ws://{host}:{port} (pipecat-ai 1.15)", flush=True)
    await runner.run(auto_end=False)


def main() -> None:
    parser = argparse.ArgumentParser(description="Harbour Leaf bot on Pipecat WebSocket")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    asyncio.run(run(args.host, args.port))


if __name__ == "__main__":
    main()
