import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeChatMessage } from "../test-utils/fixtures";
import type { ChatMessage } from "../types/api";
import { useMessageHistory } from "./useMessageHistory";

const mocks = vi.hoisted(() => ({
    fetchRoomMessages: vi.fn(),
    fetchRoomMessagesAfter: vi.fn(),
    fetchRoomMessagesBefore: vi.fn(),
}));

vi.mock("./queries/chat", () => ({
    fetchRoomMessages: mocks.fetchRoomMessages,
    fetchRoomMessagesAfter: mocks.fetchRoomMessagesAfter,
    fetchRoomMessagesBefore: mocks.fetchRoomMessagesBefore,
}));

interface HistoryProps {
    rid: string | undefined;
    max?: number;
}

function renderHistory(props: HistoryProps) {
    return renderHook(({ rid, max }: HistoryProps) => useMessageHistory(rid, max), { initialProps: props });
}

function makeContainer(opts: { scrollHeight?: number; clientHeight?: number; scrollTop?: number } = {}) {
    const el = document.createElement("div");
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: opts.scrollHeight ?? 1000 });
    Object.defineProperty(el, "clientHeight", { configurable: true, value: opts.clientHeight ?? 400 });
    Object.defineProperty(el, "scrollTop", { configurable: true, writable: true, value: opts.scrollTop ?? 0 });
    Object.defineProperty(el, "scrollTo", { configurable: true, writable: true, value: vi.fn() });
    return el;
}

function pointerEvent(type: string, pointerType: string): Event {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });

    return event;
}

beforeEach(() => {
    mocks.fetchRoomMessages.mockResolvedValue({ messages: [], total: 0 });
    mocks.fetchRoomMessagesBefore.mockResolvedValue({ messages: [], total: 0 });
});

describe("useMessageHistory first page", () => {
    it("loads the first page of messages when a room is opened", async () => {
        // given
        const first = makeChatMessage({ id: "m1" });
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [first], total: 1 });

        // when
        const { result } = renderHistory({ rid: "room-1" });

        // then
        await waitFor(() => {
            expect(result.current.messages).toEqual([first]);
        });
        expect(mocks.fetchRoomMessages).toHaveBeenCalledWith("room-1", 50);
    });

    it("reports that older history exists when the room holds more than one page", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage()], total: 120 });

        // when
        const { result } = renderHistory({ rid: "room-1" });

        // then
        await waitFor(() => {
            expect(result.current.hasMore).toBe(true);
        });
    });

    it("reports no older history when the first page covers the whole room", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage()], total: 1 });

        // when
        const { result } = renderHistory({ rid: "room-1" });

        // then
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        expect(result.current.hasMore).toBe(false);
    });

    it("stays empty and asks for nothing while there is no room", () => {
        // given
        const props: HistoryProps = { rid: undefined };

        // when
        const { result } = renderHistory(props);

        // then
        expect(result.current.messages).toEqual([]);
        expect(mocks.fetchRoomMessages).not.toHaveBeenCalled();
    });

    it("empties the list when the first page cannot be loaded", async () => {
        // given
        mocks.fetchRoomMessages.mockRejectedValue(new Error("network down"));

        // when
        const { result } = renderHistory({ rid: "room-1" });

        // then
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        expect(result.current.messages).toEqual([]);
        expect(result.current.hasMore).toBe(false);
    });

    it("shows nothing from the previous room the moment the viewer switches rooms", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m1" })], total: 1 });
        const { result, rerender } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });

        // when
        mocks.fetchRoomMessages.mockReturnValue(new Promise(() => {}));
        rerender({ rid: "room-2" });

        // then
        expect(result.current.messages).toEqual([]);
        expect(result.current.hasMore).toBe(false);
    });

    it("ignores a page that arrives after the viewer moved to another room", async () => {
        // given
        let releaseFirst: (value: { messages: ChatMessage[]; total: number }) => void = () => {};
        const stale = makeChatMessage({ id: "stale", room_id: "room-1" });
        const fresh = makeChatMessage({ id: "fresh", room_id: "room-2" });
        mocks.fetchRoomMessages.mockImplementation((rid: string) => {
            if (rid === "room-1") {
                return new Promise<{ messages: ChatMessage[]; total: number }>(resolve => {
                    releaseFirst = resolve;
                });
            }
            return Promise.resolve({ messages: [fresh], total: 1 });
        });
        const { result, rerender } = renderHistory({ rid: "room-1" });

        // when
        rerender({ rid: "room-2" });
        await waitFor(() => {
            expect(result.current.messages).toEqual([fresh]);
        });
        await act(async () => {
            releaseFirst({ messages: [stale], total: 1 });
        });

        // then
        expect(result.current.messages).toEqual([fresh]);
    });
});

describe("useMessageHistory setMessages", () => {
    it("replaces the whole list when handed a plain array", async () => {
        // given
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        const replacement = [makeChatMessage({ id: "m9" })];

        // when
        act(() => {
            result.current.setMessages(replacement);
        });

        // then
        expect(result.current.messages).toEqual(replacement);
    });

    it("hands the messages already loaded to an updater function", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m1" })], total: 1 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });

        // when
        act(() => {
            result.current.setMessages(prev => [...prev, makeChatMessage({ id: "m2" })]);
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m1", "m2"]);
    });

    it("trims the oldest messages once the list passes the cap", async () => {
        // given
        const { result } = renderHistory({ rid: "room-1", max: 2 });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });

        // when
        act(() => {
            result.current.setMessages([
                makeChatMessage({ id: "m1" }),
                makeChatMessage({ id: "m2" }),
                makeChatMessage({ id: "m3" }),
            ]);
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m2", "m3"]);
        expect(result.current.hasMore).toBe(true);
    });

    it("keeps every message when no cap was given", async () => {
        // given
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });

        // when
        act(() => {
            result.current.setMessages([
                makeChatMessage({ id: "m1" }),
                makeChatMessage({ id: "m2" }),
                makeChatMessage({ id: "m3" }),
            ]);
        });

        // then
        expect(result.current.messages).toHaveLength(3);
        expect(result.current.hasMore).toBe(false);
    });
});

describe("useMessageHistory addMessage", () => {
    it("appends a message the viewer has not seen yet", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m1" })], total: 1 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });

        // when
        act(() => {
            result.current.addMessage(makeChatMessage({ id: "m2", body: "the red truth" }));
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m1", "m2"]);
    });

    it("replaces the copy it already holds rather than showing the message twice", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({
            messages: [makeChatMessage({ id: "m1", body: "sending" })],
            total: 1,
        });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });

        // when
        act(() => {
            result.current.addMessage(makeChatMessage({ id: "m1", body: "delivered" }));
        });

        // then
        expect(result.current.messages).toHaveLength(1);
        expect(result.current.messages[0].body).toBe("delivered");
    });
});

describe("useMessageHistory older pages", () => {
    async function renderScrolledToTop(messages: ChatMessage[], total: number) {
        mocks.fetchRoomMessages.mockResolvedValue({ messages, total });
        const rendered = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(rendered.result.current.messages).toHaveLength(messages.length);
        });

        const container = makeContainer({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
        act(() => {
            rendered.result.current.containerRef(container);
        });

        return { ...rendered, container };
    }

    it("asks for the page before the oldest message it already holds", async () => {
        // given
        const oldest = makeChatMessage({ id: "m5", created_at: "2026-01-05T00:00:00Z" });
        const { result } = await renderScrolledToTop([oldest], 90);

        // when
        await act(async () => {
            result.current.handleScroll();
        });

        // then
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenCalledWith("room-1", "2026-01-05T00:00:00Z|m5", 50);
    });

    it("prepends the older page ahead of the messages already shown", async () => {
        // given
        const { result } = await renderScrolledToTop([makeChatMessage({ id: "m5" })], 90);
        mocks.fetchRoomMessagesBefore.mockResolvedValue({
            messages: [makeChatMessage({ id: "m3" }), makeChatMessage({ id: "m4" })],
            total: 90,
        });

        // when
        await act(async () => {
            result.current.handleScroll();
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m3", "m4", "m5"]);
    });

    it("drops older messages the viewer already holds when merging the page", async () => {
        // given
        const { result } = await renderScrolledToTop(
            [makeChatMessage({ id: "m4" }), makeChatMessage({ id: "m5" })],
            90,
        );
        mocks.fetchRoomMessagesBefore.mockResolvedValue({
            messages: [makeChatMessage({ id: "m3" }), makeChatMessage({ id: "m4" })],
            total: 90,
        });

        // when
        await act(async () => {
            result.current.handleScroll();
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m3", "m4", "m5"]);
    });

    it("stops offering older history once a page comes back empty", async () => {
        // given
        const { result } = await renderScrolledToTop([makeChatMessage({ id: "m5" })], 90);
        mocks.fetchRoomMessagesBefore.mockResolvedValue({ messages: [], total: 90 });

        // when
        await act(async () => {
            result.current.handleScroll();
        });

        // then
        expect(result.current.hasMore).toBe(false);
    });

    it("does not load an older page when there is no more history", async () => {
        // given
        const { result } = await renderScrolledToTop([makeChatMessage({ id: "m5" })], 1);

        // when
        await act(async () => {
            result.current.handleScroll();
        });

        // then
        expect(mocks.fetchRoomMessagesBefore).not.toHaveBeenCalled();
    });

    it("does not load an older page while the viewer is nowhere near the top", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m5" })], total: 90 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        const container = makeContainer({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 });
        act(() => {
            result.current.containerRef(container);
        });

        // when
        await act(async () => {
            result.current.handleScroll();
        });

        // then
        expect(mocks.fetchRoomMessagesBefore).not.toHaveBeenCalled();
    });
});

describe("useMessageHistory loadUntilMessage", () => {
    it("gives up immediately when there is no room", async () => {
        // given
        const { result } = renderHistory({ rid: undefined });

        // when
        let found = true;
        await act(async () => {
            found = await result.current.loadUntilMessage("m1");
        });

        // then
        expect(found).toBe(false);
        expect(mocks.fetchRoomMessagesBefore).not.toHaveBeenCalled();
    });

    it("stops at once when the message is already loaded", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m1" })], total: 90 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });

        // when
        let found = false;
        await act(async () => {
            found = await result.current.loadUntilMessage("m1");
        });

        // then
        expect(found).toBe(true);
        expect(mocks.fetchRoomMessagesBefore).not.toHaveBeenCalled();
    });

    it("walks back from the oldest message it already holds", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({
            messages: [makeChatMessage({ id: "m5", created_at: "2026-01-05T00:00:00Z" })],
            total: 900,
        });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        const pages = vi
            .when(mocks.fetchRoomMessagesBefore, { onUnmatched: "throw" })
            .calledWith("room-1", "2026-01-05T00:00:00Z|m5", 50)
            .thenResolveOnce({
                messages: [makeChatMessage({ id: "m4", created_at: "2026-01-04T00:00:00Z" })],
                total: 900,
            })
            .calledWith("room-1", "2026-01-04T00:00:00Z|m4", 50)
            .thenResolveOnce({
                messages: [makeChatMessage({ id: "m3", created_at: "2026-01-03T00:00:00Z" })],
                total: 900,
            });

        // when
        await act(async () => {
            await result.current.loadUntilMessage("ghost", undefined, 2);
        });

        // then
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenNthCalledWith(1, "room-1", "2026-01-05T00:00:00Z|m5", 50);
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenNthCalledWith(2, "room-1", "2026-01-04T00:00:00Z|m4", 50);
        expect(pages).toHaveBeenExhausted();
    });

    it("reports the message as found as soon as a page brings it in", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m5" })], total: 900 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        mocks.fetchRoomMessagesBefore.mockResolvedValue({ messages: [makeChatMessage({ id: "m4" })], total: 900 });

        // when
        let found = false;
        await act(async () => {
            found = await result.current.loadUntilMessage("m4");
        });

        // then
        expect(found).toBe(true);
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenCalledTimes(1);
    });

    it("merges every older page it walks through while hunting for the message", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m5" })], total: 90 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        const pages = vi
            .when(mocks.fetchRoomMessagesBefore, { onUnmatched: "throw" })
            .calledWith("room-1", "2026-01-01T00:00:00Z|m5", 50)
            .thenResolveOnce({ messages: [makeChatMessage({ id: "m4" })], total: 90 })
            .calledWith("room-1", "2026-01-01T00:00:00Z|m4", 50)
            .thenResolveOnce({ messages: [makeChatMessage({ id: "m3" })], total: 90 });

        // when
        await act(async () => {
            await result.current.loadUntilMessage("m1", undefined, 2);
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m3", "m4", "m5"]);
        expect(pages).toHaveBeenExhausted();
    });

    it("gives up and stops offering history when a page comes back empty", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m5" })], total: 90 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        mocks.fetchRoomMessagesBefore.mockResolvedValue({ messages: [], total: 90 });

        // when
        let found = true;
        await act(async () => {
            found = await result.current.loadUntilMessage("ghost");
        });

        // then
        expect(found).toBe(false);
        expect(result.current.hasMore).toBe(false);
    });

    it("stops after the page limit it was given", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m5" })], total: 900 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        mocks.fetchRoomMessagesBefore.mockResolvedValue({ messages: [makeChatMessage({ id: "m4" })], total: 900 });

        // when
        let found = true;
        await act(async () => {
            found = await result.current.loadUntilMessage("ghost", undefined, 1);
        });

        // then
        expect(found).toBe(false);
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenCalledTimes(1);
    });

    it("jumps straight to the timestamp it was given and keeps the merged list in order", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({
            messages: [makeChatMessage({ id: "m5", created_at: "2026-01-05T00:00:00Z" })],
            total: 90,
        });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        mocks.fetchRoomMessagesBefore.mockResolvedValue({
            messages: [makeChatMessage({ id: "m1", created_at: "2026-01-01T00:00:00Z" })],
            total: 90,
        });

        // when
        await act(async () => {
            await result.current.loadUntilMessage("m1", "2026-01-02T00:00:00Z");
        });

        // then
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenCalledWith(
            "room-1",
            "2026-01-02T00:00:00Z|ffffffff-ffff-ffff-ffff-ffffffffffff",
            50,
        );
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenCalledTimes(1);
        expect(result.current.messages.map(m => m.id)).toEqual(["m1", "m5"]);
    });
});

describe("useMessageHistory loadGap", () => {
    const old = makeChatMessage({ id: "m1", created_at: "2026-01-01T00:00:00Z" });
    const recent = makeChatMessage({ id: "m9", created_at: "2026-01-09T00:00:00Z" });
    const between = makeChatMessage({ id: "m5", created_at: "2026-01-05T00:00:00Z" });

    async function renderWithGap() {
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [recent], total: 900 });
        const rendered = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(rendered.result.current.messages).toHaveLength(1);
        });

        const container = makeContainer({ scrollTop: 300, scrollHeight: 1000, clientHeight: 400 });
        vi.spyOn(container, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 600, 400));
        act(() => {
            rendered.result.current.containerRef(container);
        });

        mocks.fetchRoomMessagesBefore.mockResolvedValueOnce({ messages: [old] });
        await act(async () => {
            await rendered.result.current.loadUntilMessage("m1", "2026-01-01T00:00:00Z");
        });
        mocks.fetchRoomMessagesBefore.mockClear();
        act(() => {
            rendered.result.current.handleScroll();
        });

        return { ...rendered, container };
    }

    it("loads what follows the old message when the hole comes up from below", async () => {
        // given
        const { result } = await renderWithGap();
        mocks.fetchRoomMessagesAfter.mockResolvedValue({ messages: [between] });

        // when
        await act(async () => {
            await result.current.loadGap(result.current.gaps[0], 450);
        });

        // then
        expect(mocks.fetchRoomMessagesAfter).toHaveBeenCalledExactlyOnceWith("room-1", "2026-01-01T00:00:00Z|m1", 50);
        expect(mocks.fetchRoomMessagesBefore).not.toHaveBeenCalled();
        expect(result.current.messages.map(m => m.id)).toEqual(["m1", "m5", "m9"]);
        expect(result.current.gaps.map(gap => gap.after.id)).toEqual(["m5"]);
    });

    it("loads what precedes the recent messages when the hole comes down from above, keeping the view still", async () => {
        // given
        const { result, container } = await renderWithGap();
        mocks.fetchRoomMessagesBefore.mockResolvedValue({ messages: [between] });
        const heights = [1000, 1600];
        Object.defineProperty(container, "scrollHeight", { get: () => heights.shift() });

        // when
        await act(async () => {
            await result.current.loadGap(result.current.gaps[0], 150);
        });

        // then
        expect(mocks.fetchRoomMessagesBefore).toHaveBeenCalledExactlyOnceWith("room-1", "2026-01-09T00:00:00Z|m9", 50);
        expect(mocks.fetchRoomMessagesAfter).not.toHaveBeenCalled();
        expect(result.current.gaps.map(gap => gap.before.id)).toEqual(["m5"]);
        await waitFor(() => {
            expect(container.scrollTop).toBe(900);
        });
    });

    it("passes a failed load on to whoever asked and keeps the hole", async () => {
        // given
        const { result } = await renderWithGap();
        mocks.fetchRoomMessagesAfter.mockRejectedValue(new Error("Failed to fetch"));

        // when
        const load = result.current.loadGap(result.current.gaps[0], 450);

        // then
        await expect(load).rejects.toThrow("Failed to fetch");
        expect(result.current.gaps).toHaveLength(1);
    });

    it("drops a page that arrives after the viewer has moved to another room", async () => {
        // given
        const { result, rerender } = await renderWithGap();
        let arrive: (page: { messages: ChatMessage[] }) => void = () => {};
        mocks.fetchRoomMessagesAfter.mockReturnValue(
            new Promise(resolve => {
                arrive = resolve;
            }),
        );
        const load = result.current.loadGap(result.current.gaps[0], 450);
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [], total: 0 });
        rerender({ rid: "room-2" });

        // when
        await act(async () => {
            arrive({ messages: [between] });
            await load;
        });

        // then
        expect(result.current.messages).toEqual([]);
        expect(result.current.gaps).toEqual([]);
    });
});

describe("useMessageHistory resync", () => {
    it("adds only the messages that arrived while the socket was down", async () => {
        // given
        const known = makeChatMessage({ id: "m1" });
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [known], total: 1 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        const missed = makeChatMessage({ id: "m2" });
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [known, missed], total: 2 });

        // when
        await act(async () => {
            await result.current.resync();
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m1", "m2"]);
    });

    it("leaves the list untouched when the refetch brings nothing new", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m1" })], total: 1 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        const before = result.current.messages;

        // when
        await act(async () => {
            await result.current.resync();
        });

        // then
        expect(result.current.messages).toBe(before);
    });

    it("does nothing when there is no room to resync", async () => {
        // given
        const { result } = renderHistory({ rid: undefined });

        // when
        await act(async () => {
            await result.current.resync();
        });

        // then
        expect(mocks.fetchRoomMessages).not.toHaveBeenCalled();
    });

    it("swallows a failed resync and keeps what it already has", async () => {
        // given
        mocks.fetchRoomMessages.mockResolvedValue({ messages: [makeChatMessage({ id: "m1" })], total: 1 });
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(result.current.messages).toHaveLength(1);
        });
        mocks.fetchRoomMessages.mockRejectedValue(new Error("socket still down"));

        // when
        await act(async () => {
            await result.current.resync();
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m1"]);
    });
});

describe("useMessageHistory scrolling", () => {
    it("scrolls the container to the bottom when forced", async () => {
        // given
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        const container = makeContainer({ scrollTop: 900, scrollHeight: 1000, clientHeight: 400 });
        act(() => {
            result.current.containerRef(container);
        });

        // when
        act(() => {
            result.current.scrollToBottom({ force: true });
        });

        // then
        await waitFor(() => {
            expect(container.scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: "smooth" });
        });
    });

    it("stays put when the viewer has scrolled up and the scroll was not forced", async () => {
        // given
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        const container = makeContainer({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
        act(() => {
            result.current.containerRef(container);
            result.current.handleScroll();
        });

        // when
        act(() => {
            result.current.scrollToBottom();
        });

        // then
        expect(container.scrollTo).not.toHaveBeenCalled();
    });

    async function renderAtBottom() {
        const rendered = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        const container = makeContainer({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 });
        act(() => {
            rendered.result.current.containerRef(container);
            rendered.result.current.scrollToBottomInstant({ force: true });
        });

        return { ...rendered, container };
    }

    function grow(container: HTMLElement, scrollHeight: number) {
        Object.defineProperty(container, "scrollHeight", { configurable: true, value: scrollHeight });
    }

    it("keeps following when a picture loads before the browser reports the last scroll", async () => {
        // given
        const { result, container } = await renderAtBottom();
        grow(container, 1600);
        act(() => {
            result.current.handleScroll();
        });

        // when
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(1600);
    });

    it("stops following once the viewer scrolls up", async () => {
        // given
        const { result, container } = await renderAtBottom();
        container.scrollTop = 200;
        act(() => {
            result.current.handleScroll();
        });

        // when
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(200);
    });

    it("follows again once the viewer scrolls back down to the end", async () => {
        // given
        const { result, container } = await renderAtBottom();
        for (const scrollTop of [200, 600]) {
            container.scrollTop = scrollTop;
            act(() => {
                result.current.handleScroll();
            });
        }
        grow(container, 1600);

        // when
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(1600);
    });

    it("stays at an old message it jumped to, even when that sits further down than the old end", async () => {
        // given
        const { result, container } = await renderAtBottom();
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 60));
        });
        mocks.fetchRoomMessagesBefore.mockResolvedValue({ messages: [makeChatMessage({ id: "m1" })] });
        await act(async () => {
            await result.current.loadUntilMessage("m1", "2026-01-01T00:00:00Z");
        });
        grow(container, 5000);
        container.scrollTop = 2900;

        // when
        act(() => {
            result.current.handleScroll();
        });
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 250));
        });
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(2900);
    });

    it("jumps to the bottom instantly without animating", async () => {
        // given
        const { result } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        const container = makeContainer({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
        act(() => {
            result.current.containerRef(container);
        });

        // when
        act(() => {
            result.current.scrollToBottomInstant({ force: true });
        });

        // then
        expect(container.scrollTop).toBe(1000);
        expect(container.scrollTo).not.toHaveBeenCalled();
    });
});

describe("useMessageHistory pointer hold", () => {
    async function renderWithContainer(props: HistoryProps = { rid: "room-1" }) {
        const rendered = renderHistory(props);
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        const container = makeContainer({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
        const message = document.createElement("div");
        const buttons = document.createElement("div");
        const button = document.createElement("button");
        buttons.dataset.holdsScroll = "";
        buttons.append(button);
        message.append(buttons);
        container.append(message);
        act(() => {
            rendered.result.current.containerRef(container);
        });

        return { ...rendered, container, message, buttons, button };
    }

    it("stops the list jumping out from under a mouse on a message's buttons", async () => {
        // given
        const { result, container, button } = await renderWithContainer();

        // when
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(0);
    });

    it("keeps following the conversation while the mouse rests anywhere else on the list", async () => {
        // given
        const { result, container, message } = await renderWithContainer();

        // when
        message.dispatchEvent(pointerEvent("pointermove", "mouse"));
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("catches the list up when the mouse moves off the buttons without leaving the list", async () => {
        // given
        const { result, container, message, button } = await renderWithContainer();
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // when
        message.dispatchEvent(pointerEvent("pointermove", "mouse"));

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("follows again when the button under the mouse disappears", async () => {
        // given
        const { result, container, buttons, button } = await renderWithContainer();
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        buttons.remove();

        // when
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("holds the list still while a message's menu is open and catches up when it closes", async () => {
        // given
        const { result, container, message } = await renderWithContainer();
        message.dataset.menuOpen = "";
        act(() => {
            result.current.scrollToBottomInstant();
        });
        expect(container.scrollTop).toBe(0);

        // when
        delete message.dataset.menuOpen;

        // then
        await waitFor(() => {
            expect(container.scrollTop).toBe(1000);
        });
    });

    it("catches the list up the moment the mouse leaves", async () => {
        // given
        const { result, container, button } = await renderWithContainer();
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // when
        container.dispatchEvent(pointerEvent("pointerleave", "mouse"));

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("still obeys a forced scroll while the mouse rests on a message's buttons", async () => {
        // given
        const { result, container, button } = await renderWithContainer();
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));

        // when
        act(() => {
            result.current.scrollToBottomInstant({ force: true });
        });

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("keeps following the conversation for a touch reader, who has no hover", async () => {
        // given
        const { result, container, button } = await renderWithContainer();

        // when
        button.dispatchEvent(pointerEvent("pointermove", "touch"));
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("keeps the head of a capped list while the mouse rests on a message's buttons", async () => {
        // given
        const { result, button } = await renderWithContainer({ rid: "room-1", max: 2 });
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));

        // when
        act(() => {
            result.current.setMessages([
                makeChatMessage({ id: "m1" }),
                makeChatMessage({ id: "m2" }),
                makeChatMessage({ id: "m3" }),
            ]);
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m1", "m2", "m3"]);
    });

    it("holds the list still when a message arrives while the mouse is on a message's buttons", async () => {
        // given
        const { result, container, button } = await renderWithContainer();
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));

        // when
        act(() => {
            result.current.addMessage(makeChatMessage({ id: "m1" }));
        });

        // then
        expect(container.scrollTop).toBe(0);
    });

    it("catches up on the message that arrived once the mouse has left", async () => {
        // given
        const { result, container, button } = await renderWithContainer();
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        act(() => {
            result.current.addMessage(makeChatMessage({ id: "m1" }));
        });

        // when
        container.dispatchEvent(pointerEvent("pointerleave", "mouse"));

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("still catches up when the wheel was nudged down while the mouse rested there", async () => {
        // given
        const { result, container, button } = await renderWithContainer();
        act(() => {
            result.current.scrollToBottomInstant({ force: true });
        });
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        Object.defineProperty(container, "scrollHeight", { configurable: true, value: 1600 });
        container.scrollTop = 1020;
        act(() => {
            result.current.handleScroll();
        });

        // when
        container.dispatchEvent(pointerEvent("pointerleave", "mouse"));

        // then
        expect(container.scrollTop).toBe(1600);
    });

    it("arms the hold again for a mouse that stays on the buttons after a forced scroll", async () => {
        // given
        const { result, container, button } = await renderWithContainer();
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        act(() => {
            result.current.scrollToBottomInstant({ force: true });
        });
        Object.defineProperty(container, "scrollHeight", { configurable: true, value: 1600 });

        // when
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        act(() => {
            result.current.scrollToBottomInstant();
        });

        // then
        expect(container.scrollTop).toBe(1000);
    });

    it("stops a mouse parked on the buttons growing the list without end", async () => {
        // given
        const { result, button } = await renderWithContainer({ rid: "room-1", max: 2 });
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        const flood = Array.from({ length: 400 }, (_, i) => makeChatMessage({ id: `m${i}` }));

        // when
        act(() => {
            result.current.setMessages(flood);
        });

        // then
        expect(result.current.messages).toHaveLength(152);
        expect(result.current.messages[151].id).toBe("m399");
    });

    it("trims the capped list again once the mouse has left", async () => {
        // given
        const { result, container, button } = await renderWithContainer({ rid: "room-1", max: 2 });
        button.dispatchEvent(pointerEvent("pointermove", "mouse"));
        container.dispatchEvent(pointerEvent("pointerleave", "mouse"));

        // when
        act(() => {
            result.current.setMessages([
                makeChatMessage({ id: "m1" }),
                makeChatMessage({ id: "m2" }),
                makeChatMessage({ id: "m3" }),
            ]);
        });

        // then
        expect(result.current.messages.map(m => m.id)).toEqual(["m2", "m3"]);
    });
});

describe("useMessageHistory cleanup", () => {
    it("disconnects the resize observer when the room view goes away", async () => {
        // given
        const disconnectSpy = vi.fn();
        class FakeResizeObserver {
            observe = vi.fn();
            unobserve = vi.fn();
            disconnect = disconnectSpy;
        }
        vi.stubGlobal("ResizeObserver", FakeResizeObserver);
        const { result, unmount } = renderHistory({ rid: "room-1" });
        await waitFor(() => {
            expect(mocks.fetchRoomMessages).toHaveBeenCalled();
        });
        act(() => {
            result.current.containerRef(makeContainer());
        });

        // when
        unmount();

        // then
        expect(disconnectSpy).toHaveBeenCalled();
    });
});
