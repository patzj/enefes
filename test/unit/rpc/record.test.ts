import { describe, expect, it } from "vitest";
import { frameRecord, RecordReader } from "../../../src/rpc/record.js";

function streamOf(...chunks: number[][]): ReadableStreamDefaultReader<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(Uint8Array.from(chunk));
      }
      controller.close();
    },
  }).getReader();
}

describe("frameRecord", () => {
  it("prefixes the message with a last-fragment header", () => {
    expect(Array.from(frameRecord(Uint8Array.of(1, 2, 3)))).toEqual([
      0x80, 0, 0, 3,
      1, 2, 3,
    ]);
  });
});

describe("RecordReader", () => {
  it("reads consecutive single-fragment records", async () => {
    const reader = new RecordReader(streamOf(
      [0x80, 0, 0, 2, 1, 2, 0x80, 0, 0, 1, 3],
    ));

    expect(Array.from(await reader.read())).toEqual([1, 2]);
    expect(Array.from(await reader.read())).toEqual([3]);
  });

  it("reassembles records split across arbitrary chunks", async () => {
    const reader = new RecordReader(streamOf(
      [0x80], [0, 0], [4, 1], [2, 3], [4],
    ));

    expect(Array.from(await reader.read())).toEqual([1, 2, 3, 4]);
  });

  it("joins multiple fragments into one record", async () => {
    const reader = new RecordReader(streamOf(
      [0, 0, 0, 2, 1, 2],
      [0, 0, 0, 0],
      [0x80, 0, 0, 1, 3],
    ));

    expect(Array.from(await reader.read())).toEqual([1, 2, 3]);
  });

  it("reads an empty record", async () => {
    const reader = new RecordReader(streamOf([0x80, 0, 0, 0]));

    expect(await reader.read()).toHaveLength(0);
  });

  it("skips empty fragments", async () => {
    const reader = new RecordReader(streamOf([0, 0, 0, 0], [0, 0, 0, 2, 1, 2], [0, 0, 0, 0], [0x80, 0, 0, 0]));

    expect(Array.from(await reader.read())).toEqual([1, 2]);
  });

  it("reads a record made only of empty fragments", async () => {
    const reader = new RecordReader(streamOf([0, 0, 0, 0], [0x80, 0, 0, 0]));

    expect(await reader.read()).toHaveLength(0);
  });

  it("allows 1024 empty non-final fragments per run and resets on payload", async () => {
    const empty = new Array<number>(4 * 1024).fill(0);
    const reader = new RecordReader(streamOf(empty, [0, 0, 0, 1, 42], empty, [0x80, 0, 0, 0]));
    expect(await reader.read()).toEqual(Uint8Array.of(42));
  });

  it("rejects the 1025th consecutive empty non-final fragment", async () => {
    const reader = new RecordReader(streamOf(new Array<number>(4 * 1025).fill(0)));
    await expect(reader.read()).rejects.toThrow("RPC too many empty fragments");
  });

  it("joins many small fragments", async () => {
    const payload = Array.from({ length: 1000 }, (_, index) => index & 0xff);
    const fragments = payload.map((byte, index) => [
      index === payload.length - 1 ? 0x80 : 0, 0, 0, 1, byte,
    ]);
    const reader = new RecordReader(streamOf(...fragments));

    expect(Array.from(await reader.read())).toEqual(payload);
  });

  it("accepts a fragmented record exactly at the limit", async () => {
    const reader = new RecordReader(streamOf([0, 0, 0, 2, 1, 2], [0x80, 0, 0, 2, 3, 4]), 4);

    expect(Array.from(await reader.read())).toEqual([1, 2, 3, 4]);
  });

  it.each([0, -1, 1.5, NaN, Infinity])("rejects the maximum record size %s", (max) => {
    expect(() => new RecordReader(streamOf(), max)).toThrow("RPC max record size invalid");
  });

  it("rejects records larger than the limit before reading them", async () => {
    const reader = new RecordReader(streamOf([0, 0, 0, 3], [1, 2, 3], [0x80, 0, 0, 2]), 4);

    await expect(reader.read()).rejects.toThrow("RPC record too large");
  });

  it("rejects a stream that ends mid-record", async () => {
    const reader = new RecordReader(streamOf([0x80, 0, 0, 4, 1, 2]));

    await expect(reader.read()).rejects.toThrow("RPC connection closed");
  });
});
