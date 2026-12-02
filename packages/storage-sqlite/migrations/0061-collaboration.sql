CREATE TABLE plan_execution_profiles (
 run_id TEXT NOT NULL, plan_revision INTEGER NOT NULL, profile_hash TEXT NOT NULL CHECK(length(profile_hash)=64),
 profile_json TEXT NOT NULL CHECK(json_valid(profile_json)), created_at TEXT NOT NULL,
 PRIMARY KEY(run_id,plan_revision), FOREIGN KEY(run_id,plan_revision) REFERENCES plan_revisions(run_id,revision)
) STRICT;
CREATE TRIGGER plan_execution_profiles_immutable BEFORE UPDATE ON plan_execution_profiles BEGIN SELECT RAISE(ABORT,'EXECUTION_PROFILE_IMMUTABLE'); END;
CREATE TABLE agent_capability_profiles (
 generation_id TEXT NOT NULL REFERENCES registry_generations(generation_id), endpoint_id TEXT NOT NULL, endpoint_revision INTEGER NOT NULL,
 profile_json TEXT NOT NULL CHECK(json_valid(profile_json)), PRIMARY KEY(generation_id,endpoint_id,endpoint_revision),
 FOREIGN KEY(endpoint_id,endpoint_revision) REFERENCES endpoint_registrations(endpoint_id,revision)
) STRICT;
CREATE TABLE team_selection_snapshots (
 attempt_id TEXT PRIMARY KEY REFERENCES attempts(attempt_id), run_id TEXT NOT NULL REFERENCES runs(run_id),
 selection_json TEXT NOT NULL CHECK(json_valid(selection_json)), created_at TEXT NOT NULL
) STRICT;
CREATE TRIGGER team_selection_snapshots_immutable BEFORE UPDATE ON team_selection_snapshots BEGIN SELECT RAISE(ABORT,'SELECTION_IMMUTABLE'); END;
CREATE TABLE recovery_checks (
 check_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(run_id), attempt_id TEXT NOT NULL REFERENCES attempts(attempt_id),
 principal_id TEXT NOT NULL, request_key TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('PENDING','CHECKING','KNOWN','INCOMPLETE','FAILED')),
 result_json TEXT NOT NULL CHECK(json_valid(result_json)), lease_owner TEXT, lease_until TEXT, next_check_at TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, retry_count INTEGER NOT NULL DEFAULT 0 CHECK(retry_count BETWEEN 0 AND 4), UNIQUE(principal_id,run_id,request_key)
) STRICT;
CREATE UNIQUE INDEX recovery_one_active ON recovery_checks(attempt_id) WHERE state IN ('PENDING','CHECKING');
CREATE INDEX recovery_due ON recovery_checks(state,next_check_at);
CREATE TABLE operation_preflights (
 preflight_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(run_id), work_id TEXT NOT NULL,
 attempt_id TEXT REFERENCES attempts(attempt_id), operation_id TEXT, mode TEXT NOT NULL CHECK(mode IN ('PLAN_SCOPE','ACTIVE_REQUEST')),
 decision TEXT NOT NULL CHECK(decision IN ('ALLOW','DENY','UNSUPPORTED')), record_json TEXT NOT NULL CHECK(json_valid(record_json)), created_at TEXT NOT NULL,
 FOREIGN KEY(run_id,work_id) REFERENCES works(run_id,work_id)
) STRICT;
CREATE INDEX preflight_run ON operation_preflights(run_id,created_at);
CREATE INDEX preflight_operation ON operation_preflights(attempt_id,operation_id);
CREATE TRIGGER preflights_immutable BEFORE UPDATE ON operation_preflights BEGIN SELECT RAISE(ABORT,'PREFLIGHT_IMMUTABLE'); END;
CREATE TABLE collaboration_links (
 run_id TEXT NOT NULL REFERENCES runs(run_id), from_type TEXT NOT NULL, from_id TEXT NOT NULL,
 relation TEXT NOT NULL CHECK(relation IN ('contains','selected','dispatched-to','called','produced','verified-by','blocked-by')),
 to_type TEXT NOT NULL, to_id TEXT NOT NULL, source_event_seq INTEGER NOT NULL CHECK(source_event_seq>=0), observed_at TEXT NOT NULL,
 PRIMARY KEY(run_id,from_type,from_id,relation,to_type,to_id)
) STRICT;
CREATE INDEX collaboration_replay ON collaboration_links(run_id,source_event_seq);
CREATE TABLE collaboration_trace_contexts (
 operation_id TEXT PRIMARY KEY, traceparent TEXT NOT NULL, tracestate TEXT, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE agent_route_ownership (
 agent_key TEXT PRIMARY KEY, endpoint_id TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;

CREATE TRIGGER collaboration_attempt_parent AFTER INSERT ON attempts BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,'work',NEW.work_id,'contains','attempt',NEW.attempt_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=NEW.run_id),0),NEW.created_at;
END;
INSERT OR IGNORE INTO collaboration_links SELECT legacy_attempt_parent.run_id,'work',legacy_attempt_parent.work_id,'contains','attempt',legacy_attempt_parent.attempt_id,0,legacy_attempt_parent.created_at FROM attempts legacy_attempt_parent;

CREATE TRIGGER collaboration_selection_parent AFTER INSERT ON attempt_dispatch_bindings BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT a.run_id,'attempt',a.attempt_id,'selected','selection',a.attempt_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=a.run_id),0),a.created_at FROM attempts a WHERE a.attempt_id=NEW.attempt_id;
END;
INSERT OR IGNORE INTO collaboration_links SELECT a.run_id,'attempt',a.attempt_id,'selected','selection',a.attempt_id,0,a.created_at FROM attempt_dispatch_bindings legacy_selection_parent,attempts a WHERE a.attempt_id=legacy_selection_parent.attempt_id;

CREATE TRIGGER collaboration_task_parent AFTER INSERT ON a2a_tasks BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,'attempt',NEW.attempt_id,'dispatched-to','task',NEW.endpoint_id||'.'||NEW.task_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=NEW.run_id),0),strftime('%Y-%m-%dT%H:%M:%fZ','now');
END;
INSERT OR IGNORE INTO collaboration_links SELECT legacy_task_parent.run_id,'attempt',legacy_task_parent.attempt_id,'dispatched-to','task',legacy_task_parent.endpoint_id||'.'||legacy_task_parent.task_id,0,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM a2a_tasks legacy_task_parent;

CREATE TRIGGER collaboration_model_parent AFTER INSERT ON model_steps BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT a.run_id,'attempt',a.attempt_id,'called','model',NEW.session_id||'.'||NEW.step_no,COALESCE((SELECT event_seq FROM runs WHERE run_id=a.run_id),0),NEW.started_at FROM agent_sessions s JOIN attempts a ON a.attempt_id=s.attempt_id WHERE s.session_id=NEW.session_id;
END;
INSERT OR IGNORE INTO collaboration_links SELECT a.run_id,'attempt',a.attempt_id,'called','model',legacy_model_parent.session_id||'.'||legacy_model_parent.step_no,0,legacy_model_parent.started_at FROM model_steps legacy_model_parent,agent_sessions s JOIN attempts a ON a.attempt_id=s.attempt_id WHERE s.session_id=legacy_model_parent.session_id;

CREATE TRIGGER collaboration_tool_parent AFTER INSERT ON tool_operations BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,'attempt',NEW.attempt_id,'called','tool',NEW.operation_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=NEW.run_id),0),strftime('%Y-%m-%dT%H:%M:%fZ','now');
END;
INSERT OR IGNORE INTO collaboration_links SELECT legacy_tool_parent.run_id,'attempt',legacy_tool_parent.attempt_id,'called','tool',legacy_tool_parent.operation_id,0,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM tool_operations legacy_tool_parent;

CREATE TRIGGER collaboration_job_parent AFTER INSERT ON runner_jobs BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT t.run_id,'tool',t.operation_id,'called','job',NEW.job_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=t.run_id),0),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM tool_operations t WHERE t.operation_id=NEW.operation_id;
END;
INSERT OR IGNORE INTO collaboration_links SELECT t.run_id,'tool',t.operation_id,'called','job',legacy_job_parent.job_id,0,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM runner_jobs legacy_job_parent,tool_operations t WHERE t.operation_id=legacy_job_parent.operation_id;

CREATE TRIGGER collaboration_artifact_parent AFTER INSERT ON artifacts BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,CASE WHEN NEW.attempt_id IS NULL THEN 'run' ELSE 'attempt' END,COALESCE(NEW.attempt_id,NEW.run_id),'produced','artifact',NEW.artifact_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=NEW.run_id),0),NEW.created_at;
END;
INSERT OR IGNORE INTO collaboration_links SELECT legacy_artifact_parent.run_id,CASE WHEN legacy_artifact_parent.attempt_id IS NULL THEN 'run' ELSE 'attempt' END,COALESCE(legacy_artifact_parent.attempt_id,legacy_artifact_parent.run_id),'produced','artifact',legacy_artifact_parent.artifact_id,0,legacy_artifact_parent.created_at FROM artifacts legacy_artifact_parent;

CREATE TRIGGER collaboration_verification_parent AFTER INSERT ON verified_work_results BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT a.run_id,'attempt',NEW.attempt_id,'verified-by','verification',NEW.attempt_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=a.run_id),0),NEW.recorded_at FROM attempts a WHERE a.attempt_id=NEW.attempt_id;
END;
INSERT OR IGNORE INTO collaboration_links SELECT a.run_id,'attempt',legacy_verification_parent.attempt_id,'verified-by','verification',legacy_verification_parent.attempt_id,0,legacy_verification_parent.recorded_at FROM verified_work_results legacy_verification_parent,attempts a WHERE a.attempt_id=legacy_verification_parent.attempt_id;

CREATE TRIGGER collaboration_preflight_parent AFTER INSERT ON operation_preflights BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,CASE WHEN NEW.attempt_id IS NULL THEN 'work' ELSE 'attempt' END,COALESCE(NEW.attempt_id,NEW.work_id),'called','preflight',NEW.preflight_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=NEW.run_id),0),NEW.created_at;
END;

CREATE TRIGGER collaboration_recovery_parent AFTER INSERT ON recovery_checks BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,'attempt',NEW.attempt_id,'called','recovery',NEW.check_id,COALESCE((SELECT event_seq FROM runs WHERE run_id=NEW.run_id),0),NEW.created_at;
END;

CREATE TRIGGER collaboration_work_parent AFTER INSERT ON plan_works BEGIN
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,'run',NEW.run_id,'contains','work',NEW.work_id,(SELECT event_seq FROM runs WHERE run_id=NEW.run_id),strftime('%Y-%m-%dT%H:%M:%fZ','now');
 INSERT OR IGNORE INTO collaboration_links SELECT NEW.run_id,'work',NEW.work_id,'blocked-by','work',json_extract(d.value,'$.workId'),(SELECT event_seq FROM runs WHERE run_id=NEW.run_id),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM work_revisions wr,json_each(wr.definition_json,'$.dependencies') d WHERE wr.run_id=NEW.run_id AND wr.work_id=NEW.work_id AND wr.revision=NEW.work_revision;
END;
INSERT OR IGNORE INTO collaboration_links SELECT p.run_id,'run',p.run_id,'contains','work',p.work_id,0,r.created_at FROM plan_works p JOIN runs r ON r.run_id=p.run_id;
INSERT OR IGNORE INTO collaboration_links SELECT p.run_id,'work',p.work_id,'blocked-by','work',json_extract(d.value,'$.workId'),0,r.created_at FROM plan_works p JOIN runs r ON r.run_id=p.run_id JOIN work_revisions wr ON wr.run_id=p.run_id AND wr.work_id=p.work_id AND wr.revision=p.work_revision,json_each(wr.definition_json,'$.dependencies') d;

CREATE TABLE scheduler_expert_policies (
 run_id TEXT NOT NULL, plan_revision INTEGER NOT NULL, work_id TEXT NOT NULL, execution_profile_ref TEXT NOT NULL, policy_hash TEXT NOT NULL,
 PRIMARY KEY(run_id,plan_revision,work_id,execution_profile_ref),
 FOREIGN KEY(run_id,plan_revision) REFERENCES plan_execution_profiles(run_id,plan_revision),
 FOREIGN KEY(run_id,work_id) REFERENCES works(run_id,work_id)
) STRICT;

CREATE TABLE expert_selection_evaluations (
 run_id TEXT NOT NULL,plan_revision INTEGER NOT NULL,work_id TEXT NOT NULL,profile_hash TEXT NOT NULL,
 registry_generation_id TEXT NOT NULL,projection_revision INTEGER NOT NULL,result_json TEXT NOT NULL CHECK(json_valid(result_json)),observed_at TEXT NOT NULL,
 PRIMARY KEY(run_id,plan_revision,work_id),FOREIGN KEY(run_id,plan_revision) REFERENCES plan_execution_profiles(run_id,plan_revision),FOREIGN KEY(run_id,work_id) REFERENCES works(run_id,work_id)
) STRICT;
CREATE TABLE collaboration_revisions(run_id TEXT PRIMARY KEY REFERENCES runs(run_id),revision INTEGER NOT NULL CHECK(revision>=0)) STRICT;
CREATE TABLE collaboration_clock(singleton_id INTEGER PRIMARY KEY CHECK(singleton_id=1),revision INTEGER NOT NULL CHECK(revision>=0)) STRICT;
INSERT INTO collaboration_clock VALUES(1,0);

CREATE TRIGGER collaboration_revision_collaboration_links_insert AFTER INSERT ON collaboration_links WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_operation_preflights_insert AFTER INSERT ON operation_preflights WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_recovery_checks_insert AFTER INSERT ON recovery_checks WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_recovery_checks_update AFTER UPDATE ON recovery_checks WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_team_selection_snapshots_insert AFTER INSERT ON team_selection_snapshots WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_expert_selection_evaluations_insert AFTER INSERT ON expert_selection_evaluations WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_expert_selection_evaluations_update AFTER UPDATE ON expert_selection_evaluations WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_attempts_update AFTER UPDATE ON attempts WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_a2a_tasks_update AFTER UPDATE ON a2a_tasks WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_runtime_tool_calls_update AFTER UPDATE ON runtime_tool_calls WHEN (SELECT run_id FROM tool_operations WHERE operation_id=NEW.operation_id) IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES((SELECT run_id FROM tool_operations WHERE operation_id=NEW.operation_id),1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_model_steps_update AFTER UPDATE ON model_steps WHEN (SELECT a.run_id FROM agent_sessions s JOIN attempts a ON a.attempt_id=s.attempt_id WHERE s.session_id=NEW.session_id) IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES((SELECT a.run_id FROM agent_sessions s JOIN attempts a ON a.attempt_id=s.attempt_id WHERE s.session_id=NEW.session_id),1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_runner_jobs_update AFTER UPDATE ON runner_jobs WHEN (SELECT run_id FROM tool_operations WHERE operation_id=NEW.operation_id) IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES((SELECT run_id FROM tool_operations WHERE operation_id=NEW.operation_id),1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;

CREATE TRIGGER collaboration_revision_artifacts_update AFTER UPDATE ON artifacts WHEN NEW.run_id IS NOT NULL BEGIN
 INSERT INTO collaboration_revisions VALUES(NEW.run_id,1) ON CONFLICT(run_id) DO UPDATE SET revision=revision+1;
 UPDATE collaboration_clock SET revision=revision+1 WHERE singleton_id=1;
END;
