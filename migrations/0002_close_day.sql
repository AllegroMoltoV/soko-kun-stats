-- Cron invocations can overlap at midnight. Closed days are immutable.
CREATE TRIGGER closed_observation BEFORE INSERT ON observations
WHEN NEW.day <= (SELECT through FROM archive WHERE singleton=1)
BEGIN
  SELECT RAISE(ABORT,'Day already closed');
END;
CREATE TRIGGER closed_daily BEFORE INSERT ON daily
WHEN NEW.status!='legacy' AND NEW.day <= (SELECT through FROM archive WHERE singleton=1)
BEGIN
  SELECT RAISE(ABORT,'Day already closed');
END;
