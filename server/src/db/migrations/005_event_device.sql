-- 이벤트를 실제로 보낸 기기. 같은 세션 ID를 두 PC에서 이어 써도 구분한다(2단계).
-- 사용자 동작 이벤트와 이전 데이터는 null.
ALTER TABLE agent_events ADD COLUMN device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL;
CREATE INDEX agent_events_device ON agent_events(device_id, received_at);
-- 업무별 기기 조회(가장 늦게 일어난 이벤트, 기기가 있는 것만)를 임시 정렬 없이
CREATE INDEX agent_events_task_at ON agent_events(task_id, at DESC, id DESC) WHERE device_id IS NOT NULL;
