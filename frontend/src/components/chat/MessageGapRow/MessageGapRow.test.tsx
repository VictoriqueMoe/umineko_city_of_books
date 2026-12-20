import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test-utils/render";
import { MessageGapRow } from "./MessageGapRow";

const LOADING = "Loading the messages in between...";

const gap = {
    after: { id: "m1", created_at: "2026-01-01T00:00:00Z" },
    before: { id: "m9", created_at: "2026-01-09T00:00:00Z" },
};

let report: (entry: Partial<IntersectionObserverEntry>) => void = () => {};

class FakeIntersectionObserver {
    constructor(callback: IntersectionObserverCallback) {
        report = entry => {
            callback([entry as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        };
    }

    observe() {}

    disconnect() {}
}

async function show(top: number) {
    await act(async () => {
        report({ isIntersecting: true, boundingClientRect: new DOMRect(0, top, 100, 20) });
    });
}

beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
});

describe("MessageGapRow", () => {
    it("asks for nothing while it is out of view", async () => {
        // given
        const onLoad = vi.fn().mockResolvedValue(undefined);
        renderWithProviders(<MessageGapRow gap={gap} className="row" onLoad={onLoad} />);

        // when
        await act(async () => {
            report({ isIntersecting: false });
        });

        // then
        expect(screen.getByText(LOADING)).toBeInTheDocument();
        expect(onLoad).not.toHaveBeenCalled();
    });

    it("asks for the missing messages once when it comes into view, saying where it is", async () => {
        // given
        const onLoad = vi.fn().mockReturnValue(new Promise(() => {}));
        renderWithProviders(<MessageGapRow gap={gap} className="row" onLoad={onLoad} />);

        // when
        await show(420);
        await show(300);

        // then
        expect(onLoad).toHaveBeenCalledExactlyOnceWith(gap, 420);
    });

    it("says why when loading fails and loads again on request", async () => {
        // given
        const user = userEvent.setup();
        const onLoad = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(undefined);
        renderWithProviders(<MessageGapRow gap={gap} className="row" onLoad={onLoad} />);
        await show(420);
        expect(screen.getByRole("alert")).toHaveTextContent("Failed to fetch");

        // when
        await user.click(screen.getByRole("button", { name: "Try again" }));
        await show(420);

        // then
        expect(screen.getByText(LOADING)).toBeInTheDocument();
        expect(onLoad).toHaveBeenCalledTimes(2);
    });
});
