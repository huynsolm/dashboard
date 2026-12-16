import { z } from 'zod';

export const LINK_TYPES = ['prod', 'dev', 'repo', 'pr', 'file', 'doc', 'design', 'server', 'session', 'other'] as const;
export type LinkType = (typeof LINK_TYPES)[number];

export const HttpUrlSchema = z
  .string()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'http(s) 주소만 쓸 수 있습니다');

export const LinkInputSchema = z.object({
  type: z.enum(LINK_TYPES),
  label: z.string().trim().min(1).max(60),
  url: HttpUrlSchema,
});
export type LinkInput = z.infer<typeof LinkInputSchema>;
