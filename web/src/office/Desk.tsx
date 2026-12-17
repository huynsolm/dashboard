import type { CSSProperties } from 'react';
import type { OfficeTool, Seat } from '../types';
import { agoText, elapsedText, seatLook, seatName } from './model';
import { characterSheet, furnitureSheet } from './sprites';

export function spriteStyle(sheet: { url: string; frames: number }): CSSProperties {
  return { backgroundImage: `url("${sheet.url}")`, '--frames': sheet.frames } as CSSProperties;
}

// 자리 하나: 캐릭터(버튼)와 책상 카드 4줄(이름, 제목, 상태·경과, 기기)
export function Desk(props: {
  tool: OfficeTool;
  seat: Seat;
  now: Date;
  demo: boolean;
  onOpen: (seat: Seat, tool: OfficeTool) => void;
  highlight: boolean;
  crossConflict?: boolean;
}) {
  const { tool, seat, now, onOpen, highlight, crossConflict } = props;
  const look = seatLook(tool, seat);
  const name = seatName(tool, seat);
  const task = seat.task;
  const label = [name, look.text, task?.title].filter(Boolean).join(', ');
  const working = look.pose === 'type';
  const device = tool.kind === 'server' ? 'VPS' : !tool.autoCollect ? '수동' : (task?.deviceName ?? '');
  const showElapsed = task && tool.autoCollect && look.pose !== 'sleep';
  return (
    <div className={`seat pose-${look.pose}${highlight ? ' hl' : ''}${working ? ' working' : ''}${task?.conflict ? ' conflict' : ''}${look.waitsForMe ? ' waits' : ''}`}>
      <button type="button" className={`desk pose-${look.pose}`} aria-label={label} disabled={!task} onClick={() => task && onOpen(seat, tool)}>
        <span className="monitor sprite" style={spriteStyle(furnitureSheet('monitor', working))} aria-hidden="true" />
        <span className="char sprite" style={spriteStyle(characterSheet(tool.slug, look.pose))} aria-hidden="true" />
        <span className="desk-top sprite" style={spriteStyle(furnitureSheet('desk'))} aria-hidden="true" />
        {look.pose === 'raise' && <span className="bubble" aria-hidden="true">승인!</span>}
        {look.pose === 'look' && <span className="bubble" aria-hidden="true">확인?</span>}
        {crossConflict && (
          <span className="conflict-badge" aria-hidden="true">
            ⇄
          </span>
        )}
      </button>
      <div className="card">
        <b className="name one-line">{name}</b>
        <span className="title one-line" title={task?.title ?? ''}>
          {task?.title ?? '—'}
        </span>
        <span className="state one-line">
          {look.text}
          {showElapsed ? ` · ${elapsedText(task, now)}` : ''}
          {!task && tool.connection === 'idle' && tool.lastActivityAt ? (
            <>
              <span className="sep"> · </span>
              <span className="ago">마지막 활동 {agoText(tool.lastActivityAt, now)}</span>
            </>
          ) : null}
        </span>
        {device && <span className="device">{device}</span>}
      </div>
    </div>
  );
}
