import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { ApiError } from "../../api/client";
import { createTestQueryClient, providerWrapper } from "../../test-utils/render";
import type { CreateBannedWordRequest } from "../../types/api";
import {
    describeChatSendFailure,
    readBotsWillBeKicked,
    readChatSendRejection,
    useAddChatMessageReaction,
    useBanChatRoomMember,
    useClearChatRoomAvatar,
    useClearChatRoomMemberTimeout,
    useCreateChatRoomBannedWord,
    useCreateGroupRoom,
    useDeleteChatMessage,
    useDeleteChatRoom,
    useDeleteChatRoomBannedWord,
    useEditChatMessage,
    useForceMuteVoiceParticipant,
    useInviteChatRoomMembers,
    useJoinChatRoom,
    useKickChatRoomMember,
    useLeaveChatRoom,
    useMarkChatRoomRead,
    usePinChatMessage,
    useRemoveChatMessageReaction,
    useSendChatMessage,
    useSendFirstDMMessage,
    useSetChatRoomMemberNickname,
    useSetChatRoomMemberTimeout,
    useSetChatRoomMuted,
    useUnbanChatRoomMember,
    useUnlockChatRoomMemberNickname,
    useUnpinChatMessage,
    useUpdateChatRoomBannedWord,
    useUpdateChatRoomNickname,
    useUploadChatRoomAvatar,
} from "./chat";

const mocks = vi.hoisted(() => ({
    addChatMessageReaction: vi.fn(),
    banChatRoomMember: vi.fn(),
    clearChatRoomAvatar: vi.fn(),
    clearChatRoomMemberTimeout: vi.fn(),
    createChatRoomBannedWord: vi.fn(),
    createGroupRoom: vi.fn(),
    deleteChatMessage: vi.fn(),
    deleteChatRoom: vi.fn(),
    deleteChatRoomBannedWord: vi.fn(),
    editChatMessage: vi.fn(),
    forceMuteVoiceParticipant: vi.fn(),
    inviteChatRoomMembers: vi.fn(),
    joinChatRoom: vi.fn(),
    kickChatRoomMember: vi.fn(),
    leaveChatRoom: vi.fn(),
    markChatRoomRead: vi.fn(),
    pinChatMessage: vi.fn(),
    removeChatMessageReaction: vi.fn(),
    sendChatMessage: vi.fn(),
    sendFirstDMMessage: vi.fn(),
    setChatRoomMemberNickname: vi.fn(),
    setChatRoomMemberTimeout: vi.fn(),
    setChatRoomMuted: vi.fn(),
    unbanChatRoomMember: vi.fn(),
    unlockChatRoomMemberNickname: vi.fn(),
    unpinChatMessage: vi.fn(),
    updateChatRoomBannedWord: vi.fn(),
    updateChatRoomNickname: vi.fn(),
    uploadChatRoomAvatar: vi.fn(),
}));

vi.mock("../../api/endpoints/chat", () => mocks);

const roomsKey = ["chat", "rooms"];
const roomId = "11111111-1111-1111-1111-111111111111";
const userId = "22222222-2222-2222-2222-222222222222";
const messageId = "33333333-3333-3333-3333-333333333333";
const ruleId = "44444444-4444-4444-4444-444444444444";
const roomKey = ["chat", "rooms", roomId];
const membersKey = ["chat", "room", roomId, "members"];
const bannedWordsKey = ["chat", "rooms", roomId, "banned-words"];
const pinnedKey = ["chat", "room", roomId, "pinned"];

interface PinnedList {
    messages: { id: string }[];
}

type SendCase = {
    name: string;
    useHook: () => { mutateAsync: (variables: never) => Promise<unknown> };
    variables: unknown;
    endpoint: Mock;
    args: unknown[];
};

const bannedWord: CreateBannedWordRequest = {
    pattern: "goat",
    match_mode: "substring",
    case_sensitive: false,
    action: "delete",
};

function harness() {
    const queryClient = createTestQueryClient();
    const invalidateQueries = vi.spyOn(queryClient, "invalidateQueries");

    return { invalidateQueries, queryClient, wrapper: providerWrapper({ queryClient }) };
}

function makeFile(name = "avatar.png") {
    return new File(["gold"], name, { type: "image/png" });
}

beforeEach(() => {
    for (const fn of Object.values(mocks)) {
        fn.mockResolvedValue(undefined);
    }
});

describe("useCreateGroupRoom", () => {
    const payload = {
        name: "the rokkenjima parlour",
        description: "for tea and murder",
        is_public: true,
        is_rp: false,
        tags: ["umineko"],
        member_ids: [userId],
    };

    it("sends the whole room payload to the api", async () => {
        // given
        const { wrapper } = harness();
        mocks.createGroupRoom.mockResolvedValue({ id: roomId });
        const { result } = renderHook(() => useCreateGroupRoom(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(payload);
        });

        // then
        expect(mocks.createGroupRoom).toHaveBeenCalledWith(payload);
    });

    it("refreshes the room lists once the room exists", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        mocks.createGroupRoom.mockResolvedValue({ id: roomId });
        const { result } = renderHook(() => useCreateGroupRoom(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(payload);
        });

        // then
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomsKey });
    });

    it("leaves the room lists alone when the room could not be created", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        mocks.createGroupRoom.mockRejectedValue(new Error("name is taken"));
        const { result } = renderHook(() => useCreateGroupRoom(), { wrapper });

        // when
        await act(async () => {
            await expect(result.current.mutateAsync(payload)).rejects.toThrow("name is taken");
        });

        // then
        expect(invalidateQueries).not.toHaveBeenCalled();
    });
});

describe("useJoinChatRoom", () => {
    it("joins the room as a visible member by default", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useJoinChatRoom(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ roomId });
        });

        // then
        expect(mocks.joinChatRoom).toHaveBeenCalledWith(roomId, { ghost: undefined });
    });

    it("passes the ghost flag through when the joiner wants to lurk", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useJoinChatRoom(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ roomId, ghost: true });
        });

        // then
        expect(mocks.joinChatRoom).toHaveBeenCalledWith(roomId, { ghost: true });
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomsKey });
    });
});

describe("useLeaveChatRoom", () => {
    it("leaves the room it was handed and refreshes the room lists", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useLeaveChatRoom(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(roomId);
        });

        // then
        expect(mocks.leaveChatRoom).toHaveBeenCalledWith(roomId);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomsKey });
    });
});

describe("useDeleteChatRoom", () => {
    it("deletes the room it was handed and refreshes the room lists", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useDeleteChatRoom(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(roomId);
        });

        // then
        expect(mocks.deleteChatRoom).toHaveBeenCalledWith(roomId);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomsKey });
    });
});

describe("useSetChatRoomMuted", () => {
    it("mutes the room and refreshes the room lists", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        mocks.setChatRoomMuted.mockResolvedValue({ muted: true });
        const { result } = renderHook(() => useSetChatRoomMuted(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ roomId, muted: true });
        });

        // then
        expect(mocks.setChatRoomMuted).toHaveBeenCalledWith(roomId, true);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomsKey });
    });

    it("unmutes the room when it is asked to", async () => {
        // given
        const { wrapper } = harness();
        mocks.setChatRoomMuted.mockResolvedValue({ muted: false });
        const { result } = renderHook(() => useSetChatRoomMuted(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ roomId, muted: false });
        });

        // then
        expect(mocks.setChatRoomMuted).toHaveBeenCalledWith(roomId, false);
    });
});

describe("useKickChatRoomMember", () => {
    it("kicks the member from the room the hook was built for", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useKickChatRoomMember(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(userId);
        });

        // then
        expect(mocks.kickChatRoomMember).toHaveBeenCalledWith(roomId, userId);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomKey });
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: membersKey });
    });

    it("marks the cached member list stale so the kicked member disappears", async () => {
        // given
        const { wrapper, queryClient } = harness();
        queryClient.setQueryDefaults(["chat", "room"], { gcTime: Infinity });
        queryClient.setQueryData(membersKey, { members: [{ user_id: userId }] });
        const { result } = renderHook(() => useKickChatRoomMember(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(userId);
        });

        // then
        expect(queryClient.getQueryState(membersKey)?.isInvalidated).toBe(true);
    });
});

describe("useBanChatRoomMember", () => {
    it("sends the reason along with the member being banned", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useBanChatRoomMember(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ userId, reason: "spoiling the endgame" });
        });

        // then
        expect(mocks.banChatRoomMember).toHaveBeenCalledWith(roomId, userId, "spoiling the endgame");
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomKey });
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: membersKey });
    });

    it("leaves the room caches alone when the ban is refused", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        mocks.banChatRoomMember.mockRejectedValue(new Error("cannot ban the host"));
        const { result } = renderHook(() => useBanChatRoomMember(roomId), { wrapper });

        // when
        await act(async () => {
            await expect(result.current.mutateAsync({ userId, reason: "none" })).rejects.toThrow("cannot ban the host");
        });

        // then
        expect(invalidateQueries).not.toHaveBeenCalled();
    });
});

describe("useUnbanChatRoomMember", () => {
    it("lifts the ban on the member it was handed", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useUnbanChatRoomMember(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(userId);
        });

        // then
        expect(mocks.unbanChatRoomMember).toHaveBeenCalledWith(roomId, userId);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomKey });
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: membersKey });
    });
});

describe("useCreateChatRoomBannedWord", () => {
    it("creates the rule against the room and refreshes only the banned words", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        mocks.createChatRoomBannedWord.mockResolvedValue({ id: ruleId });
        const { result } = renderHook(() => useCreateChatRoomBannedWord(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(bannedWord);
        });

        // then
        expect(mocks.createChatRoomBannedWord).toHaveBeenCalledWith(roomId, bannedWord);
        expect(invalidateQueries).toHaveBeenCalledExactlyOnceWith({ queryKey: bannedWordsKey });
    });
});

describe("useUpdateChatRoomBannedWord", () => {
    it("sends the rule id and the replacement rule", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const req: CreateBannedWordRequest = { ...bannedWord, action: "kick" };
        const { result } = renderHook(() => useUpdateChatRoomBannedWord(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ ruleId, req });
        });

        // then
        expect(mocks.updateChatRoomBannedWord).toHaveBeenCalledWith(roomId, ruleId, req);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: bannedWordsKey });
    });
});

describe("useDeleteChatRoomBannedWord", () => {
    it("deletes the rule it was handed and refreshes the banned words", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useDeleteChatRoomBannedWord(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(ruleId);
        });

        // then
        expect(mocks.deleteChatRoomBannedWord).toHaveBeenCalledWith(roomId, ruleId);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: bannedWordsKey });
    });
});

describe("useInviteChatRoomMembers", () => {
    it("invites the whole batch of users in one call", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        mocks.inviteChatRoomMembers.mockResolvedValue({ invited_count: 2, skipped_count: 1 });
        const { result } = renderHook(() => useInviteChatRoomMembers(roomId), { wrapper });

        // when
        let invited: { invited_count: number; skipped_count: number } | undefined;
        await act(async () => {
            invited = await result.current.mutateAsync([userId, "battler"]);
        });

        // then
        expect(mocks.inviteChatRoomMembers).toHaveBeenCalledWith(roomId, [userId, "battler"]);
        expect(invited).toEqual({ invited_count: 2, skipped_count: 1 });
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: roomKey });
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: membersKey });
    });

    it("marks the cached member list stale so the invited members appear", async () => {
        // given
        const { wrapper, queryClient } = harness();
        queryClient.setQueryDefaults(["chat", "room"], { gcTime: Infinity });
        queryClient.setQueryData(membersKey, { members: [] });
        const { result } = renderHook(() => useInviteChatRoomMembers(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync([userId]);
        });

        // then
        expect(queryClient.getQueryState(membersKey)?.isInvalidated).toBe(true);
    });
});

describe("useSendChatMessage", () => {
    it("sends the message payload to the room named in the send itself", async () => {
        // given
        const { wrapper } = harness();
        mocks.sendChatMessage.mockResolvedValue({ id: messageId });
        const { result } = renderHook(() => useSendChatMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ roomId, body: "hello rokkenjima" });
        });

        // then
        expect(mocks.sendChatMessage).toHaveBeenCalledWith(roomId, { body: "hello rokkenjima" });
    });

    it("carries the reply target, the attachments and the client nonce through untouched", async () => {
        // given
        const { wrapper } = harness();
        const media = [{ upload_id: "upload-1", is_spoiler: false }];
        const { result } = renderHook(() => useSendChatMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({
                roomId,
                body: "a reply",
                reply_to_id: messageId,
                media,
                client_nonce: "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
            });
        });

        // then
        expect(mocks.sendChatMessage).toHaveBeenCalledWith(roomId, {
            body: "a reply",
            reply_to_id: messageId,
            media,
            client_nonce: "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
        });
    });

    it("invalidates nothing because new messages arrive over the socket", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useSendChatMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ roomId, body: "hello" });
        });

        // then
        expect(invalidateQueries).not.toHaveBeenCalled();
    });
});

describe("useSendFirstDMMessage", () => {
    it("sends the recipient, the body and no media when none were picked", async () => {
        // given
        const { wrapper } = harness();
        mocks.sendFirstDMMessage.mockResolvedValue({ room: { id: roomId }, message: { id: messageId } });
        const { result } = renderHook(() => useSendFirstDMMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ recipientId: userId, body: "are you there" });
        });

        // then
        expect(mocks.sendFirstDMMessage).toHaveBeenCalledWith(userId, { body: "are you there" });
    });

    it("passes the client nonce through so a retried first message is stored once", async () => {
        // given
        const { wrapper } = harness();
        const nonce = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
        mocks.sendFirstDMMessage.mockResolvedValue({ room: { id: roomId }, message: { id: messageId } });
        const { result } = renderHook(() => useSendFirstDMMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ recipientId: userId, body: "are you there", client_nonce: nonce });
        });

        // then
        expect(mocks.sendFirstDMMessage).toHaveBeenCalledWith(userId, { body: "are you there", client_nonce: nonce });
    });

    it("returns the freshly created room together with the message", async () => {
        // given
        const { wrapper } = harness();
        const media = [{ upload_id: "upload-1", is_spoiler: false }];
        mocks.sendFirstDMMessage.mockResolvedValue({ room: { id: roomId }, message: { id: messageId } });
        const { result } = renderHook(() => useSendFirstDMMessage(), { wrapper });

        // when
        let sent: { room: { id: string }; message: { id: string } } | undefined;
        await act(async () => {
            sent = await result.current.mutateAsync({ recipientId: userId, body: "a gift", media });
        });

        // then
        expect(mocks.sendFirstDMMessage).toHaveBeenCalledWith(userId, { body: "a gift", media });
        expect(sent).toEqual({ room: { id: roomId }, message: { id: messageId } });
    });
});

describe("resending a chat message", () => {
    const nonce = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";

    const cases: SendCase[] = [
        {
            name: "a room message",
            useHook: () => useSendChatMessage(),
            variables: { roomId, body: "are you there", client_nonce: nonce },
            endpoint: mocks.sendChatMessage,
            args: [roomId, { body: "are you there", client_nonce: nonce }],
        },
        {
            name: "a first direct message",
            useHook: () => useSendFirstDMMessage(),
            variables: { recipientId: userId, body: "are you there", client_nonce: nonce },
            endpoint: mocks.sendFirstDMMessage,
            args: [userId, { body: "are you there", client_nonce: nonce }],
        },
    ];

    async function settle(useHook: SendCase["useHook"], variables: unknown) {
        const { wrapper } = harness();
        const { result } = renderHook(useHook, { wrapper });

        let outcome: unknown;
        await act(async () => {
            const settled = result.current.mutateAsync(variables as never).catch((error: unknown) => error);
            await vi.runAllTimersAsync();
            outcome = await settled;
        });

        return outcome;
    }

    beforeEach(() => {
        vi.useFakeTimers();
        for (const { endpoint } of cases) {
            endpoint.mockReset();
        }
    });

    it.each(cases)(
        "sends $name again under the same nonce when the first try got no answer",
        async ({ useHook, variables, endpoint, args }) => {
            // given
            const delivered = { id: messageId };
            endpoint.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(delivered);

            // when
            const outcome = await settle(useHook, variables);

            // then
            expect(endpoint.mock.calls).toEqual([args, args]);
            expect(outcome).toBe(delivered);
        },
    );

    it.each(cases)(
        "reports the failure of $name when the second try gets no answer either",
        async ({ useHook, variables, endpoint }) => {
            // given
            const unanswered = new TypeError("Failed to fetch");
            endpoint.mockRejectedValue(unanswered);

            // when
            const outcome = await settle(useHook, variables);

            // then
            expect(endpoint).toHaveBeenCalledTimes(2);
            expect(outcome).toBe(unanswered);
        },
    );

    it.each(cases)(
        "never resends $name once the server has answered with an error",
        async ({ useHook, variables, endpoint }) => {
            // given
            const refused = new ApiError(403, "you are timed out", null);
            endpoint.mockRejectedValue(refused);

            // when
            const outcome = await settle(useHook, variables);

            // then
            expect(endpoint).toHaveBeenCalledOnce();
            expect(outcome).toBe(refused);
        },
    );
});

describe("useMarkChatRoomRead", () => {
    it("marks the room it was handed as read without touching the cache", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useMarkChatRoomRead(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(roomId);
        });

        // then
        expect(mocks.markChatRoomRead).toHaveBeenCalledWith(roomId);
        expect(invalidateQueries).not.toHaveBeenCalled();
    });
});

describe("useUpdateChatRoomNickname", () => {
    it("sends the nickname the member chose for themselves", async () => {
        // given
        const { wrapper } = harness();
        mocks.updateChatRoomNickname.mockResolvedValue({ user_id: userId });
        const { result } = renderHook(() => useUpdateChatRoomNickname(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync("the golden witch");
        });

        // then
        expect(mocks.updateChatRoomNickname).toHaveBeenCalledWith(roomId, "the golden witch");
    });
});

describe("useSetChatRoomMemberNickname", () => {
    it("sends the member and the nickname a moderator forced on them", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useSetChatRoomMemberNickname(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ userId, nickname: "goat" });
        });

        // then
        expect(mocks.setChatRoomMemberNickname).toHaveBeenCalledWith(roomId, userId, "goat");
    });
});

describe("useUnlockChatRoomMemberNickname", () => {
    it("unlocks the nickname of the member it was handed", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useUnlockChatRoomMemberNickname(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(userId);
        });

        // then
        expect(mocks.unlockChatRoomMemberNickname).toHaveBeenCalledWith(roomId, userId);
    });
});

describe("useSetChatRoomMemberTimeout", () => {
    it("spreads the amount and the unit into positional arguments", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useSetChatRoomMemberTimeout(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ userId, amount: 10, unit: "minutes" });
        });

        // then
        expect(mocks.setChatRoomMemberTimeout).toHaveBeenCalledWith(roomId, userId, 10, "minutes");
    });
});

describe("useClearChatRoomMemberTimeout", () => {
    it("clears the timeout of the member it was handed", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useClearChatRoomMemberTimeout(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(userId);
        });

        // then
        expect(mocks.clearChatRoomMemberTimeout).toHaveBeenCalledWith(roomId, userId);
    });
});

describe("useUploadChatRoomAvatar", () => {
    it("uploads the chosen file against the room the hook was built for", async () => {
        // given
        const { wrapper } = harness();
        const file = makeFile();
        const { result } = renderHook(() => useUploadChatRoomAvatar(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(file);
        });

        // then
        expect(mocks.uploadChatRoomAvatar).toHaveBeenCalledWith(roomId, file);
    });
});

describe("useClearChatRoomAvatar", () => {
    it("clears the avatar with no arguments beyond the room", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useClearChatRoomAvatar(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync();
        });

        // then
        expect(mocks.clearChatRoomAvatar).toHaveBeenCalledWith(roomId);
    });
});

describe("useDeleteChatMessage", () => {
    it("deletes the message it was handed", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useDeleteChatMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(messageId);
        });

        // then
        expect(mocks.deleteChatMessage).toHaveBeenCalledWith(messageId);
    });

    it("surfaces the failure to the caller", async () => {
        // given
        const { wrapper } = harness();
        mocks.deleteChatMessage.mockRejectedValue(new Error("too old to delete"));
        const { result } = renderHook(() => useDeleteChatMessage(), { wrapper });

        // when
        await act(async () => {
            await expect(result.current.mutateAsync(messageId)).rejects.toThrow("too old to delete");
        });

        // then
        await waitFor(() => {
            expect(result.current.isError).toBe(true);
        });
        expect(result.current.error).toEqual(new Error("too old to delete"));
    });
});

describe("useEditChatMessage", () => {
    it("sends the message id and the new body", async () => {
        // given
        const { wrapper } = harness();
        mocks.editChatMessage.mockResolvedValue({ id: messageId, body: "edited" });
        const { result } = renderHook(() => useEditChatMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ messageId, body: "edited" });
        });

        // then
        expect(mocks.editChatMessage).toHaveBeenCalledWith(messageId, "edited");
    });
});

describe("usePinChatMessage", () => {
    it("pins the message and refreshes the pinned panel of the room it knows about", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => usePinChatMessage(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(messageId);
        });

        // then
        expect(mocks.pinChatMessage).toHaveBeenCalledWith(messageId);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: pinnedKey });
    });

    it("pins the message without touching the cache when no room was given", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => usePinChatMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(messageId);
        });

        // then
        expect(mocks.pinChatMessage).toHaveBeenCalledWith(messageId);
        expect(invalidateQueries).not.toHaveBeenCalled();
    });
});

describe("useUnpinChatMessage", () => {
    it("unpins the message and refreshes the pinned panel of the room it knows about", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useUnpinChatMessage(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(messageId);
        });

        // then
        expect(mocks.unpinChatMessage).toHaveBeenCalledWith(messageId);
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: pinnedKey });
    });

    it("drops the unpinned message from the cached pin list", async () => {
        // given
        const { wrapper, queryClient } = harness();
        const setQueryData = vi.spyOn(queryClient, "setQueryData");
        const { result } = renderHook(() => useUnpinChatMessage(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(messageId);
        });

        // then
        const [key, updater] = setQueryData.mock.calls[0];
        const apply = updater as (prev: PinnedList) => PinnedList;
        expect(key).toEqual(pinnedKey);
        expect(apply({ messages: [{ id: messageId }, { id: "other" }] }).messages.map(m => m.id)).toEqual(["other"]);
    });

    it("leaves the cached pin list alone when the unpin fails", async () => {
        // given
        const { wrapper, queryClient, invalidateQueries } = harness();
        const setQueryData = vi.spyOn(queryClient, "setQueryData");
        mocks.unpinChatMessage.mockRejectedValue(new Error("the witch forbids it"));
        const { result } = renderHook(() => useUnpinChatMessage(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(messageId).catch(() => {});
        });

        // then
        expect(setQueryData).not.toHaveBeenCalled();
        expect(invalidateQueries).not.toHaveBeenCalled();
    });

    it("unpins the message without touching the cache when no room was given", async () => {
        // given
        const { wrapper, invalidateQueries } = harness();
        const { result } = renderHook(() => useUnpinChatMessage(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync(messageId);
        });

        // then
        expect(invalidateQueries).not.toHaveBeenCalled();
    });
});

describe("useForceMuteVoiceParticipant", () => {
    it("force mutes the named participant in the room it was given", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useForceMuteVoiceParticipant(roomId), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ userId, muted: true });
        });

        // then
        expect(mocks.forceMuteVoiceParticipant).toHaveBeenCalledWith(roomId, userId, true);
    });

    it("fails loudly rather than silently when no room is open", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useForceMuteVoiceParticipant(null), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ userId, muted: true }).catch(() => {});
        });

        // then
        await waitFor(() => {
            expect(result.current.error).toEqual(new Error("No chat room is open."));
        });
        expect(mocks.forceMuteVoiceParticipant).not.toHaveBeenCalled();
    });
});

describe("useAddChatMessageReaction", () => {
    it("sends the message and the emoji as separate arguments", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useAddChatMessageReaction(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ messageId, emoji: "🦋" });
        });

        // then
        expect(mocks.addChatMessageReaction).toHaveBeenCalledWith(messageId, "🦋");
    });
});

describe("useRemoveChatMessageReaction", () => {
    it("sends the message and the emoji being taken back", async () => {
        // given
        const { wrapper } = harness();
        const { result } = renderHook(() => useRemoveChatMessageReaction(), { wrapper });

        // when
        await act(async () => {
            await result.current.mutateAsync({ messageId, emoji: "🦋" });
        });

        // then
        expect(mocks.removeChatMessageReaction).toHaveBeenCalledWith(messageId, "🦋");
    });
});

describe("readChatSendRejection", () => {
    it("reads the blocked pattern and the kick out of a rejected send", () => {
        // given
        const error = new ApiError(422, "blocked", { code: "banned_word", pattern: "goats", action: "kick" });

        // when
        const rejection = readChatSendRejection(error);

        // then
        expect(rejection?.bannedWord).toEqual({ pattern: "goats", kicked: true });
    });

    it("reads a rule that blocks the message without kicking the sender", () => {
        // given
        const error = new ApiError(422, "blocked", { code: "banned_word", pattern: "goats" });

        // when
        const rejection = readChatSendRejection(error);

        // then
        expect(rejection?.bannedWord).toEqual({ pattern: "goats", kicked: false });
    });

    it("hands back the error field the server sent", () => {
        // given
        const error = new ApiError(403, "nope", { error: "You are muted in this room" });

        // when
        const rejection = readChatSendRejection(error);

        // then
        expect(rejection).toEqual({ bannedWord: null, serverMessage: "You are muted in this room" });
    });

    it("reads nothing out of a failure that never reached the server", () => {
        // given
        const error = new Error("network is down");

        // when
        const rejection = readChatSendRejection(error);

        // then
        expect(rejection).toBeNull();
    });
});

describe("describeChatSendFailure", () => {
    interface FailureCase {
        name: string;
        error: unknown;
        want: string;
    }

    const failureCases: FailureCase[] = [
        {
            name: "explains a banned word rejection including the kick",
            error: new ApiError(422, "blocked", { code: "banned_word", pattern: "goats", action: "kick" }),
            want: 'Message blocked by banned-word rule "goats". You have been kicked from this room.',
        },
        {
            name: "omits the kick notice when the rule only blocks the message",
            error: new ApiError(422, "blocked", { code: "banned_word", pattern: "goats" }),
            want: 'Message blocked by banned-word rule "goats".',
        },
        {
            name: "surfaces the error field the server returned",
            error: new ApiError(403, "nope", { error: "You are muted in this room" }),
            want: "You are muted in this room",
        },
        {
            name: "falls back to the thrown error message for a plain failure",
            error: new Error("network is down"),
            want: "network is down",
        },
        {
            name: "falls back to a generic sentence for something that is not an error at all",
            error: "nonsense",
            want: "Failed to send message",
        },
    ];

    for (const failureCase of failureCases) {
        it(failureCase.name, () => {
            // when
            const description = describeChatSendFailure(failureCase.error);

            // then
            expect(description).toBe(failureCase.want);
        });
    }
});

describe("readBotsWillBeKicked", () => {
    it("lists the bots the server says the change would remove", () => {
        // given
        const bots = [{ id: "bot-1", username: "beatrice", display_name: "Beatrice" }];
        const error = new ApiError(409, "bots", { code: "bots_will_be_kicked", bots });

        // when
        const kicked = readBotsWillBeKicked(error);

        // then
        expect(kicked).toEqual(bots);
    });

    it("reports an empty list when the server names no bots", () => {
        // given
        const error = new ApiError(409, "bots", { code: "bots_will_be_kicked" });

        // when
        const kicked = readBotsWillBeKicked(error);

        // then
        expect(kicked).toEqual([]);
    });

    it("reads nothing out of a conflict about something else", () => {
        // given
        const error = new ApiError(409, "nope", { code: "name_taken" });

        // when
        const kicked = readBotsWillBeKicked(error);

        // then
        expect(kicked).toBeNull();
    });

    it("reads nothing out of a failure that never reached the server", () => {
        // given
        const error = new Error("network is down");

        // when
        const kicked = readBotsWillBeKicked(error);

        // then
        expect(kicked).toBeNull();
    });
});
