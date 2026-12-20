import { useEffect, useRef, useState } from "react";
import type { MessageGap } from "../../../domain/chat/messageStore";
import { errorMessage } from "../../../utils/errorMessage";
import { Button } from "../../Button/Button";

const LOAD_FAILED = "Couldn't load the messages in between.";

type MessageGapRowProps = {
    gap: MessageGap;
    className: string;
    onLoad: (gap: MessageGap, rowTop: number) => Promise<void>;
};

export function MessageGapRow({ gap, className, onLoad }: MessageGapRowProps) {
    const rowRef = useRef<HTMLDivElement>(null);
    const requestedRef = useRef(false);
    const [failure, setFailure] = useState<string | null>(null);

    useEffect(() => {
        const row = rowRef.current;
        if (!row || failure !== null) {
            return;
        }

        const observer = new IntersectionObserver(entries => {
            const visible = entries.find(entry => entry.isIntersecting);
            if (!visible || requestedRef.current) {
                return;
            }

            requestedRef.current = true;
            onLoad(gap, visible.boundingClientRect.top).catch((thrown: unknown) => {
                requestedRef.current = false;
                setFailure(errorMessage(thrown, LOAD_FAILED));
            });
        });
        observer.observe(row);

        return () => {
            observer.disconnect();
        };
    }, [gap, failure, onLoad]);

    return (
        <div ref={rowRef} className={className}>
            {failure === null ? (
                "Loading the messages in between..."
            ) : (
                <>
                    <span role="alert">{failure}</span>{" "}
                    <Button variant="ghost" size="small" onClick={() => setFailure(null)}>
                        Try again
                    </Button>
                </>
            )}
        </div>
    );
}
