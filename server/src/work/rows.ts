import { z } from 'zod';
import { HttpUrlSchema } from '../links.js';
import { KstDaySchema } from './dates.js';

// 업무 기록 값 규칙. API 입력(camelCase)과 백업 복원(snake_case)이 같은 상수를 쓴다.
export const LIMITS = {
  workType: 100,
  summary: 200,
  service: 50,
  category: 50,
  tag: 50,
  tags: 10,
  note: 500,
  entryDetail: 2000,
  presetLabel: 50,
} as const;

export const HOURS = z
  .number()
  .min(0)
  .max(24)
  .refine((h) => Math.abs(h * 10 - Math.round(h * 10)) < 1e-9, '시간은 소수 첫째 자리까지');

/** 하루 기준 시간 설정(work.daily_target_hours): API 입력과 백업 복원이 같은 범위를 쓴다 */
export const TARGET_KEY = 'work.daily_target_hours';
export const TARGET_HOURS = z.number().min(1).max(24);
export function parseTargetHours(v: unknown): number | null {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const r = TARGET_HOURS.safeParse(Number(v));
  return r.success ? r.data : null;
}

export const PROGRESS = z.number().int().min(0).max(100);
export const ENTRY_STATUS = z.enum(['doing', 'done']);
export const PRESET_KIND = z.enum(['service', 'category', 'work_class', 'work_type']);

const isoStamp = z.string().min(1).max(40);
const bit = z.union([z.literal(0), z.literal(1)]);
const id = z.number().int().positive();

export function presetLabelMax(kind: z.infer<typeof PRESET_KIND>): number {
  return kind === 'work_type' ? LIMITS.workType : LIMITS.presetLabel;
}

/** 진척도와 상태가 맞는지(done=100, doing=0~99) */
export function progressFits(status: 'doing' | 'done', progress: number): boolean {
  return status === 'done' ? progress === 100 : progress >= 0 && progress <= 99;
}

// 백업 한 줄(snake_case) 검사
export const WorkRowSchemas = {
  work_presets: z
    .object({
      id,
      kind: PRESET_KIND,
      label: z.string().min(1).max(LIMITS.workType),
      sort: z.number().int(),
      archived: bit,
      default_service: z.string().max(LIMITS.service).nullable(),
      default_category: z.string().max(LIMITS.category).nullable(),
      default_work_class: z.string().max(LIMITS.category).nullable(),
    })
    .refine((r) => r.label.length <= presetLabelMax(r.kind), '프리셋 이름이 너무 깁니다'),
  work_items: z
    .object({
      id,
      work_type: z.string().min(1).max(LIMITS.workType),
      summary: z.string().max(LIMITS.summary),
      service: z.string().min(1).max(LIMITS.service),
      category: z.string().max(LIMITS.category),
      work_class: z.string().max(LIMITS.category),
      start_date: KstDaySchema.nullable(),
      due_date: KstDaySchema.nullable(),
      planned: bit,
      url: HttpUrlSchema.nullable(),
      note: z.string().max(LIMITS.note),
      project_id: id.nullable(),
      activity_date: z.string(), // 복원 뒤 refreshActivity가 다시 계산한다
      created_at: isoStamp.refine((s) => !Number.isNaN(Date.parse(s)), '시각이 올바르지 않습니다'),
      updated_at: isoStamp,
    })
    .refine((r) => !r.start_date || !r.due_date || r.due_date >= r.start_date, '목표일이 착수일보다 앞섭니다'),
  work_item_tags: z.object({ work_item_id: id, tag: z.string().min(1).max(LIMITS.tag), position: z.number().int().min(0) }),
  work_entries: z
    .object({
      id,
      work_item_id: id,
      date: KstDaySchema,
      hours: HOURS,
      detail: z.string().max(LIMITS.entryDetail),
      status: ENTRY_STATUS,
      progress: PROGRESS,
      created_at: isoStamp,
      updated_at: isoStamp,
    })
    .refine((r) => progressFits(r.status, r.progress), '진척도가 상태와 맞지 않습니다'),
  work_item_tasks: z.object({ work_item_id: id, task_id: id }),
};

export type WorkTable = keyof typeof WorkRowSchemas;
