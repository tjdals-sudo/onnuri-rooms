"use client";
import { useEffect, useRef } from "react";
import { getBrowserSupabase } from "./supabase/client";

/** fn 을 minGapMs 에 한 번까지만 부른다. 그 사이의 호출은 묶어 끝에 한 번 부른다. minGapMs 0 이면 매번 바로 */
export function coalesce(fn: () => void, minGapMs: number) {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    timer = null;
    last = Date.now();
    fn();
  };
  return {
    call() {
      const wait = last + minGapMs - Date.now();
      if (wait <= 0) run();
      else timer ??= setTimeout(run, wait);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * 관리자가 예약·장소를 바꾸면 DB 트리거가 공개 채널 'rooms-public' 로 'change' 를 방송한다.
 * channelName 으로 다른 공개 채널(예: 엔젤트리 'angel-admin')도 받을 수 있다. 신호를 받으면 onChange 를 호출해 다시 조회한다. 보조로 pollMs 마다 폴링한다.
 * minGapMs: onChange 를 이 간격에 한 번까지만 부른다. pollOnlyVisible: 탭이 가려져 있으면 폴링을 건너뛴다(돌아오면 바로 새로 읽는다).
 */
export function useRealtimeRefresh(onChange: () => void, pollMs = 60_000, channelName = "rooms-public", minGapMs = 0, pollOnlyVisible = false) {
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  });

  useEffect(() => {
    const refresh = coalesce(() => cb.current(), minGapMs);
    const sb = getBrowserSupabase();
    const channel = sb
      .channel(channelName, { config: { private: false } })
      .on("broadcast", { event: "change" }, () => refresh.call())
      .subscribe();

    const timer = setInterval(() => {
      if (!pollOnlyVisible || document.visibilityState === "visible") refresh.call();
    }, pollMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh.call();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(timer);
      refresh.cancel();
      document.removeEventListener("visibilitychange", onVisible);
      sb.removeChannel(channel);
    };
  }, [pollMs, channelName, minGapMs, pollOnlyVisible]);
}
