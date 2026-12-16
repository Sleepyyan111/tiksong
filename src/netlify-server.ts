import server from "./server";

// Netlify Functions and its build run in separate environments. The server
// talks to the same public Supabase project as the browser unless configured otherwise.
process.env["SUPABASE_URL"] ||= import.meta.env["VITE_SUPABASE_URL"];
process.env["SUPABASE_PUBLISHABLE_KEY"] ||= import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

export default server;
