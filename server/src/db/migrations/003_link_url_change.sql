-- 링크 주소 자체가 바뀌면 예전 주소를 연 기록은 지운다(열어 본 적 없는 주소가 '최근 열어본 링크'에 나오지 않게).
-- 이름·순서·고정만 바꾸면 기록은 유지한다.
CREATE TRIGGER project_links_url_change AFTER UPDATE OF url ON project_links
WHEN old.url IS NOT new.url
BEGIN
  DELETE FROM link_opens WHERE link_kind = 'project' AND link_id = old.id;
END;

CREATE TRIGGER task_links_url_change AFTER UPDATE OF url ON task_links
WHEN old.url IS NOT new.url
BEGIN
  DELETE FROM link_opens WHERE link_kind = 'task' AND link_id = old.id;
END;
