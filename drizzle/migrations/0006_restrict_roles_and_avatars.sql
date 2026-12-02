DROP POLICY IF EXISTS "roles readable" ON public.user_roles;
CREATE POLICY "roles read own or staff" ON public.user_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.get_user_badge(_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN 'user'
    WHEN public.has_role(_user_id,'owner') THEN 'owner'
    WHEN public.has_role(_user_id,'admin') THEN 'admin' ELSE 'user' END
$$;
REVOKE EXECUTE ON FUNCTION public.get_user_badge(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_user_badge(uuid) TO authenticated;

DROP POLICY IF EXISTS "avatars public read" ON storage.objects;
CREATE POLICY "avatars signed-in read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND (select auth.uid()) IS NOT NULL);