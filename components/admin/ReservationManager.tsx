"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { syncNextgenNow } from "@/lib/actions/sheets";
import { addDaysToKey, addMonthsToKey, fmtDateKeyKo, toDateKey } from "@/lib/time";
import type { Department, Reservation, Room } from "@/lib/types";
import AdminCalendar from "./AdminCalendar";
import RoomPicker from "./RoomPicker";
import SlotPicker from "./SlotPicker";
import ReservationForm, { type FormInitial } from "./ReservationForm";
import ReservationTable from "./ReservationTable";
import DeleteReservationDialog from "./DeleteReservationDialog";

export default function ReservationManager({
  rooms,
  departments,
  reservations,
  admins,
  monthKey,
  initialDate,
  error,
}: {
  rooms: Room[];
  departments: Department[];
  reservations: Reservation[];
  admins: Record<string, string>;
  monthKey: string;
  initialDate: string;
  error: string | null;
}) {
  const router = useRouter();
  const [dateKey, setDateKey] = useState(initialDate);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [form, setForm] = useState<{ initial: FormInitial; editing: Reservation | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Reservation | null>(null);
  const [syncing, startSync] = useTransition();
  const [syncError, setSyncError] = useState<string | null>(null);

  // 서버에서 받은 initialDate 가 바뀌면(월 이동) 선택 날짜도 맞춘다 — 렌더 중 상태 조정 패턴
  const [prevInitial, setPrevInitial] = useState(initialDate);
  if (initialDate !== prevInitial) {
    setPrevInitial(initialDate);
    setDateKey(initialDate);
  }
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const activeRooms = useMemo(() => rooms.filter((r) => r.is_active), [rooms]);
  const selectedRoom = activeRooms.find((r) => r.id === roomId) ?? null;

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of reservations) {
      const k = toDateKey(r.start_at);
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [reservations]);

  const gotoMonth = (delta: number) => {
    const m = addMonthsToKey(monthKey, delta);
    router.push(`/admin?month=${m}`);
  };
  const selectDate = (d: string) => {
    setDateKey(d);
    if (d.slice(0, 7) !== monthKey) router.push(`/admin?month=${d.slice(0, 7)}&date=${d}`);
  };

  const openNew = (startTime?: string, endTime?: string) =>
    setForm({ initial: { room_id: roomId ?? undefined, dateKey, startTime, endTime }, editing: null });

  const openEdit = (r: Reservation) => setForm({ initial: { room_id: r.room_id, dateKey: toDateKey(r.start_at) }, editing: r });

  // 복사: 달력에서 고른 날짜로. 원본과 같은 날을 보고 있으면 다음 주 같은 요일로
  const openCopy = (r: Reservation) => {
    const src = toDateKey(r.start_at);
    setForm({ initial: { room_id: r.room_id, dateKey: dateKey === src ? addDaysToKey(src, 7) : dateKey, copyFrom: r }, editing: null });
  };

  const saved = (msg: string) => {
    setForm(null);
    setToast(msg);
    router.refresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">예약 관리</h1>
        <div className="flex gap-2">
          <a className="btn" href={`/api/export?month=${monthKey}`} download>
            ⬇ {monthKey} 엑셀 다운로드
          </a>
          <button
            className="btn"
            disabled={syncing}
            title="차세대 일요주일 장소예약 구글 시트를 읽어 예약에 반영합니다 (매일 새벽에도 자동 반영)"
            onClick={() =>
              startSync(async () => {
                setSyncError(null);
                const r = await syncNextgenNow();
                if (!r.ok) return setSyncError(r.error);
                const { added, removed, duplicates, warnings } = r.data;
                setToast(
                  `차세대 시트 반영: 추가 ${added}건, 삭제 ${removed}건` +
                    (duplicates ? `, 이미 있어 건너뜀 ${duplicates}건` : "") +
                    (warnings.length ? ` · 확인 필요: ${warnings.join(" / ")}` : ""),
                );
                router.refresh();
              })
            }
          >
            {syncing ? "반영 중…" : "⟳ 차세대 시트 지금 반영"}
          </button>
          <button className="btn btn-primary" onClick={() => openNew()}>
            ＋ 새 예약
          </button>
        </div>
      </div>

      {(error || syncError) && <div className="card border-danger/40 bg-red-50 p-3 text-danger">{error || syncError}</div>}
      {toast && (
        <div role="status" className="card border-ok/40 bg-green-50 p-3 text-ok">
          {toast}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <AdminCalendar monthKey={monthKey} counts={counts} selected={dateKey} onSelect={selectDate} onMonthChange={gotoMonth} />
          <div className="card p-3">
            <h2 className="mb-2 text-base font-bold">① 장소 선택</h2>
            <RoomPicker rooms={activeRooms} selectedId={roomId} onSelect={setRoomId} />
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="card p-4">
            <h2 className="mb-1 text-lg font-bold">② 시간 선택 · {fmtDateKeyKo(dateKey)}</h2>
            {selectedRoom ? (
              <SlotPicker key={`${selectedRoom.id}-${dateKey}`} room={selectedRoom} dateKey={dateKey} reservations={reservations} onPick={(s, e) => openNew(s, e)} onEdit={openEdit} onCopy={openCopy} onDelete={setDeleting} />
            ) : (
              <p className="py-6 text-center text-muted">왼쪽에서 장소를 먼저 선택해 주세요. 이미 찬 시간은 선택할 수 없게 표시됩니다.</p>
            )}
          </div>

          <ReservationTable
            rooms={rooms}
            reservations={reservations}
            admins={admins}
            monthKey={monthKey}
            onEdit={openEdit}
            onCopy={openCopy}
            onChanged={(msg) => {
              setToast(msg);
              router.refresh();
            }}
          />
        </div>
      </div>

      {form && (
        <ReservationForm
          rooms={activeRooms}
          departments={departments}
          initial={form.initial}
          editing={form.editing}
          onClose={() => setForm(null)}
          onSaved={saved}
        />
      )}
      {deleting && (
        <DeleteReservationDialog
          reservation={deleting}
          roomName={rooms.find((r) => r.id === deleting.room_id)?.name}
          onClose={() => setDeleting(null)}
          onDeleted={(msg) => {
            setDeleting(null);
            saved(msg);
          }}
        />
      )}
    </div>
  );
}
