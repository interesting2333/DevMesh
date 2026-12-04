CREATE TABLE conversation_model_selections (
 conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id),
 input_revision INTEGER NOT NULL CHECK(input_revision > 0),
 selection_json TEXT NOT NULL CHECK(json_valid(selection_json)),
 PRIMARY KEY(conversation_id, input_revision)
) STRICT;
CREATE TRIGGER conversation_models_immutable BEFORE UPDATE ON conversation_model_selections
BEGIN SELECT RAISE(ABORT, 'CONVERSATION_MODEL_IMMUTABLE'); END;
