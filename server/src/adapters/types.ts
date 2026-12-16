// 12절 향후 확장: AI에게 업무 지시·분배. 1단계에서는 타입만 두고 구현하지 않는다.
import type { ToolSlug } from '../tools/seed.js';

export type DispatchResult = { accepted: boolean; taskSessionId?: string; error?: string };

export interface AgentAdapter {
  tool: ToolSlug;
  canDispatch(): boolean;
  dispatch(cmd: { projectId: number | null; instruction: string }): Promise<DispatchResult>;
}
