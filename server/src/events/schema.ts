import { z } from 'zod';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 모르는 키는 버린다(zod object 기본 동작). 프롬프트·도구 입출력은 여기서 사라진다.
export const EventSchema = z.object({
  eventId: z.string().regex(UUID),
  tool: z.string().min(1).max(30),
  event: z.string().min(1).max(64),
  sessionId: z.string().min(1).max(200),
  remote: z.string().max(500).optional(),
  branch: z.string().max(200).optional(),
  at: z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), '시각 형식이 올바르지 않습니다')
    .optional(),
  title: z.string().max(200).optional(),
  terminationReason: z.string().max(40).optional(),
});
export type EventInput = z.infer<typeof EventSchema>;
