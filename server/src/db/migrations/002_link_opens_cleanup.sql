-- 링크를 지우면 그 링크의 열람 기록도 지운다.
-- project_links·task_links의 id는 다시 쓰일 수 있어, 남은 기록이 다른 링크를 가리키지 않게 한다.
DELETE FROM link_opens WHERE link_kind = 'project' AND link_id NOT IN (SELECT id FROM project_links);
DELETE FROM link_opens WHERE link_kind = 'task' AND link_id NOT IN (SELECT id FROM task_links);

CREATE TRIGGER project_links_cleanup_opens AFTER DELETE ON project_links
BEGIN
  DELETE FROM link_opens WHERE link_kind = 'project' AND link_id = old.id;
END;

CREATE TRIGGER task_links_cleanup_opens AFTER DELETE ON task_links
BEGIN
  DELETE FROM link_opens WHERE link_kind = 'task' AND link_id = old.id;
END;
