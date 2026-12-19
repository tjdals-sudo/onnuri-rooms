import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { coalesce } from "@/lib/use-realtime-refresh";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("minGapMs 0 이면 부를 때마다 바로 부른다", () => {
  const fn = vi.fn();
  const c = coalesce(fn, 0);
  c.call(); c.call(); c.call();
  expect(fn).toHaveBeenCalledTimes(3);
});
test("minGapMs 안의 호출은 묶어서 끝에 한 번 더 부른다", () => {
  const fn = vi.fn();
  const c = coalesce(fn, 3000);
  c.call(); c.call(); c.call();
  expect(fn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2999);
  expect(fn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(fn).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(10_000);
  expect(fn).toHaveBeenCalledTimes(2);
  c.call();
  expect(fn).toHaveBeenCalledTimes(3);
});
test("cancel 뒤에는 남은 호출을 부르지 않는다", () => {
  const fn = vi.fn();
  const c = coalesce(fn, 3000);
  c.call(); c.call(); c.cancel();
  vi.advanceTimersByTime(5000);
  expect(fn).toHaveBeenCalledTimes(1);
});
