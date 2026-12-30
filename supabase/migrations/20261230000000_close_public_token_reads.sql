-- Two rules let anybody holding the site's public key list every share link and every pending team invitation,
-- with their secret tokens (and, for invitations, the invited e-mail addresses): "valid" was the only condition,
-- not "the one whose token you already know". A token that anyone can read off the table protects nothing.
--
-- Both rules go. Looking a link or an invitation up by its token is the server's job, done with the service role
-- and an exact match on the token; members of the project or team still see their own through the other rules.
drop policy if exists "Anyone can access valid share link" on public.share_links;
drop policy if exists "Anyone can view valid invite by token" on public.team_invites;
