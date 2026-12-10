-- Remove the rows left by the pre-launch delivery test.
delete from public.gifts where to_id like 'test-bot-%';
