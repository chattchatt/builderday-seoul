-- Remove gifts sent to the test bots during the on-device check.
delete from public.gifts where to_id like 'test-bot-%' or to_name = 'TestBot';
