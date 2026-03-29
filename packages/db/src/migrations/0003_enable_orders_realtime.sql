DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'order'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public."order";
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'order_item'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_item;
  END IF;
END
$$;
