-- What an editor may call the two directions of a question, such as "Keep the
-- buffer" and "Shrink the buffer", shown in place of "Supports" and "Opposes".
-- They name supporting and opposing the thing in the title, whichever of the
-- two the question asks about. Null on both uses the usual words.
ALTER TABLE questions ADD COLUMN support_label TEXT;
ALTER TABLE questions ADD COLUMN oppose_label TEXT;
