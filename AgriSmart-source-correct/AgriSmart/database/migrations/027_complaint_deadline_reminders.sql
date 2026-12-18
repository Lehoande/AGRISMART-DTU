ALTER TABLE complaints
  ADD COLUMN due_reminder_sent_at DATETIME NULL,
  ADD COLUMN overdue_reminder_sent_at DATETIME NULL;

CREATE INDEX ix_complaints_deadline_reminders
  ON complaints (status, due_at, due_reminder_sent_at, overdue_reminder_sent_at);
