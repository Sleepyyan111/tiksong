import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Library, Link2, ListMusic, Settings, UserRound } from "lucide-react";
import { playlistsQuery } from "@/lib/library";

export function LibrarySidebar() {
  const { data: playlists = [] } = useQuery(playlistsQuery);
  return (
    <aside className="nova-sidebar">
      <Link to="/playlists" className="nova-wordmark" aria-label="Nova library">
        <img src="/brand/nova-180.png" alt="" width="32" height="32" /> Nova
      </Link>
      <nav className="nova-sections" aria-label="Main navigation">
        <Link to="/playlists" activeOptions={{ exact: true }}><Library />Library</Link>
        <Link to="/import"><Link2 />Import</Link>
        <Link to="/profile"><UserRound />Profile</Link>
      </nav>
      <h2 className="type-caption">Playlists</h2>
      <nav className="nova-playlists" aria-label="Your playlists">
        <Link to="/playlists/$id" params={{ id: "all" }}><Library /><span>Saved</span></Link>
        {playlists.map(playlist => (
          <Link key={playlist.id} to="/playlists/$id" params={{ id: playlist.id }}>
            <ListMusic /><span>{playlist.name}</span>
          </Link>
        ))}
      </nav>
      <Link to="/settings" className="nova-sidebar-settings"><Settings />Settings</Link>
    </aside>
  );
}
