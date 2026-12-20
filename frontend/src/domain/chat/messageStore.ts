import type { ChatMessage } from "../../types/api";

export const MAX_MESSAGE_ID = "ffffffff-ffff-ffff-ffff-ffffffffffff";

export interface MessageCursorSource {
    created_at: string;
    id: string;
}

export function beforeCursor(message: MessageCursorSource): string {
    return `${message.created_at}|${message.id}`;
}

export function dedupeById(known: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
    const existing = new Set(known.map(message => message.id));
    const unique: ChatMessage[] = [];

    for (const message of incoming) {
        if (existing.has(message.id)) {
            continue;
        }

        unique.push(message);
        existing.add(message.id);
    }

    return unique;
}

function compareChronological(a: MessageCursorSource, b: MessageCursorSource): number {
    const ta = Date.parse(a.created_at);
    const tb = Date.parse(b.created_at);
    if (ta !== tb) {
        return ta - tb;
    }

    return a.id.localeCompare(b.id);
}

export function mergeChronological(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
    const merged = [...current, ...dedupeById(current, incoming)];
    merged.sort(compareChronological);

    return merged;
}

export interface TrimResult {
    messages: ChatMessage[];
    trimmed: boolean;
}

export function trimToWindow(current: ChatMessage[], limit: number | undefined): TrimResult {
    if (limit === undefined || current.length <= limit) {
        return { messages: current, trimmed: false };
    }

    return { messages: current.slice(current.length - limit), trimmed: true };
}

export function appendIfUnknown(current: ChatMessage[], message: ChatMessage): ChatMessage[] {
    if (current.some(m => m.id === message.id)) {
        return current;
    }

    return [...current, message];
}

export function upsertById(current: ChatMessage[], message: ChatMessage): ChatMessage[] {
    const idx = current.findIndex(m => m.id === message.id);
    if (idx === -1) {
        return [...current, message];
    }

    const next = current.slice();
    next[idx] = message;

    return next;
}

export type MessageGap = {
    after: MessageCursorSource;
    before: MessageCursorSource;
};

export type MessageGapEdge = keyof MessageGap;

export const NO_GAPS: MessageGap[] = [];

function sameGap(a: MessageGap, b: MessageGap): boolean {
    return a.after.id === b.after.id && a.before.id === b.before.id;
}

function locateGaps(messages: ChatMessage[], edges: MessageCursorSource[]): MessageGap[] {
    if (edges.length === 0) {
        return NO_GAPS;
    }

    const gaps: MessageGap[] = [];
    for (const edge of edges) {
        const next = messages.findIndex(message => compareChronological(message, edge) > 0);
        if (next < 1) {
            continue;
        }

        const before = messages[next];
        if (gaps.some(gap => gap.before.id === before.id)) {
            continue;
        }

        gaps.push({
            after: { created_at: edge.created_at, id: edge.id },
            before: { created_at: before.created_at, id: before.id },
        });
    }

    return gaps;
}

export type MessagePatch = (current: ChatMessage[]) => ChatMessage[];

export interface MessageListState {
    roomId: string | undefined;
    messages: ChatMessage[];
    hasMore: boolean;
    gaps: MessageGap[];
}

export type MessageListAction =
    | { type: "roomOpened"; roomId: string | undefined }
    | { type: "historyLoaded"; roomId: string; messages: ChatMessage[]; total: number }
    | { type: "historyFailed"; roomId: string }
    | { type: "seeded"; roomId: string; messages: ChatMessage[] }
    | { type: "messageReceived"; roomId: string | undefined; message: ChatMessage; limit?: number }
    | { type: "messageUpserted"; roomId: string | undefined; message: ChatMessage; limit?: number }
    | { type: "olderLoaded"; roomId: string | undefined; messages: ChatMessage[]; limit?: number }
    | { type: "gapLoaded"; roomId: string | undefined; messages: ChatMessage[]; limit?: number }
    | {
          type: "gapFilled";
          roomId: string;
          gap: MessageGap;
          edge: MessageGapEdge;
          messages: ChatMessage[];
          limit?: number;
      }
    | { type: "resynced"; roomId: string | undefined; messages: ChatMessage[]; limit?: number }
    | { type: "messagesPatched"; roomId: string | undefined; patch: MessagePatch; limit?: number }
    | { type: "hasMoreChanged"; hasMore: boolean };

export function emptyMessageList(roomId: string | undefined): MessageListState {
    return { roomId, messages: [], hasMore: false, gaps: NO_GAPS };
}

function messagesFor(state: MessageListState, roomId: string | undefined): ChatMessage[] {
    return state.roomId === roomId ? state.messages : [];
}

function gapEdgesFor(state: MessageListState, roomId: string | undefined): MessageCursorSource[] {
    return state.roomId === roomId ? state.gaps.map(gap => gap.after) : [];
}

function windowed(
    state: MessageListState,
    roomId: string | undefined,
    next: ChatMessage[],
    limit: number | undefined,
    gapEdges = gapEdgesFor(state, roomId),
): MessageListState {
    const { messages, trimmed } = trimToWindow(next, limit);

    return {
        roomId,
        messages,
        hasMore: trimmed || (state.roomId === roomId && state.hasMore),
        gaps: locateGaps(messages, gapEdges),
    };
}

function joinRun(
    state: MessageListState,
    roomId: string | undefined,
    run: ChatMessage[],
    from: MessageCursorSource,
    to: MessageCursorSource,
    limit: number | undefined,
): MessageListState {
    const base = messagesFor(state, roomId);
    const known = new Set(base.map(message => message.id));
    const gapEdges = gapEdgesFor(state, roomId).filter(
        edge => compareChronological(edge, from) < 0 || compareChronological(edge, to) >= 0,
    );

    if (from === run[0] && !known.has(from.id)) {
        const earlier = base.filter(message => compareChronological(message, from) < 0);
        gapEdges.push(...earlier.slice(-1));
    }

    if (to === run[run.length - 1] && !known.has(to.id)) {
        gapEdges.push(to);
    }

    return windowed(state, roomId, mergeChronological(base, run), limit, gapEdges);
}

export function messageListReducer(state: MessageListState, action: MessageListAction): MessageListState {
    switch (action.type) {
        case "roomOpened": {
            if (state.roomId === action.roomId) {
                return state;
            }

            return emptyMessageList(action.roomId);
        }
        case "historyLoaded": {
            return {
                roomId: action.roomId,
                messages: action.messages,
                hasMore: action.messages.length < action.total,
                gaps: NO_GAPS,
            };
        }
        case "historyFailed": {
            return emptyMessageList(action.roomId);
        }
        case "seeded": {
            return { roomId: action.roomId, messages: action.messages, hasMore: false, gaps: NO_GAPS };
        }
        case "messageReceived": {
            const base = messagesFor(state, action.roomId);

            return windowed(state, action.roomId, appendIfUnknown(base, action.message), action.limit);
        }
        case "messageUpserted": {
            const base = messagesFor(state, action.roomId);

            return windowed(state, action.roomId, upsertById(base, action.message), action.limit);
        }
        case "olderLoaded": {
            const base = messagesFor(state, action.roomId);

            return windowed(state, action.roomId, [...dedupeById(base, action.messages), ...base], action.limit);
        }
        case "gapLoaded":
        case "resynced": {
            const { roomId, messages: run, limit } = action;
            const base = messagesFor(state, roomId);
            if (dedupeById(base, run).length === 0) {
                return windowed(state, roomId, base, limit);
            }

            return joinRun(state, roomId, run, run[0], run[run.length - 1], limit);
        }
        case "gapFilled": {
            const { roomId, gap, edge, messages: run, limit } = action;
            if (state.roomId !== roomId || !state.gaps.some(open => sameGap(open, gap))) {
                return state;
            }

            if (edge === "after") {
                return joinRun(state, roomId, run, gap.after, run[run.length - 1] ?? gap.before, limit);
            }

            return joinRun(state, roomId, run, run[0] ?? gap.after, gap.before, limit);
        }
        case "messagesPatched": {
            const base = messagesFor(state, action.roomId);

            return windowed(state, action.roomId, action.patch(base), action.limit);
        }
        case "hasMoreChanged": {
            return { ...state, hasMore: action.hasMore };
        }
    }
}
