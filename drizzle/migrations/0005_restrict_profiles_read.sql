DROP POLICY IF EXISTS "profiles read" ON public.profiles;
CREATE POLICY "profiles read own or staff" ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.search_profiles(_q text)
RETURNS TABLE (id uuid, username text, display_name text, bio text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.username, p.display_name, p.bio, p.avatar_url FROM public.profiles p
  WHERE auth.uid() IS NOT NULL
    AND (coalesce(_q,'') = '' OR p.username ILIKE '%' || _q || '%' OR p.display_name ILIKE '%' || _q || '%')
  ORDER BY p.created_at DESC LIMIT 30
$$;
CREATE OR REPLACE FUNCTION public.get_profiles(_ids uuid[])
RETURNS TABLE (id uuid, username text, display_name text, bio text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.username, p.display_name, p.bio, p.avatar_url FROM public.profiles p
  WHERE auth.uid() IS NOT NULL AND p.id = ANY(_ids) LIMIT 200
$$;
REVOKE EXECUTE ON FUNCTION public.search_profiles(text), public.get_profiles(uuid[]) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.search_profiles(text), public.get_profiles(uuid[]) TO authenticated;