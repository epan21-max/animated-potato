import type { StreamEvent } from "./protocol";

export interface SseContext<T> {
  send: (event: T) => void;
  signal: AbortSignal;
}

/**
 * Server-side helper: runs `handler` and forwards its `send()` calls to the client as
 * `data: <json>\n\n` frames. Aborts the handler when the client disconnects or stops generation.
 */
export function createSseResponse<T = StreamEvent>(request: Request, handler: (ctx: SseContext<T>) => Promise<void>) {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: T) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };
      request.signal.addEventListener("abort", () => abort.abort(request.signal.reason), { once: true });
      handler({ send, signal: abort.signal })
        .catch((err) => {
          console.error("[codepilot:chat] unhandled stream error", err);
        })
        .finally(() => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        });
    },
    cancel(reason) {
      closed = true;
      abort.abort(reason);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
