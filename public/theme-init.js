// Loaded as a plain blocking <script src> in <head>, so it still runs before first paint.
// Kept in a file, not inline, so the site's Content-Security-Policy can forbid inline
// scripts (security audit 2026-12, F6-03). The code below is unchanged from index.html.
// Applies the colour scheme before first paint, so there is no flash.
// Dark is the default: only an explicit 'light' opts out. The cookie is
// read first because it is shared across *.empowered.vote, so a choice
// made in another EV product carries here. See src/lib/colorScheme.ts.
//
// ev_theme is the estate-wide name (essentials shipped it 2026-05-05). ev_color_scheme
// is this repo's own pre-2026-10-27 name, still read so a member who chose light here
// keeps it. Nothing writes the old name any more.
(function(){var m=document.cookie.match(/(?:^|;\s*)ev_theme=(light|dark)(?:;|$)/)||document.cookie.match(/(?:^|;\s*)ev_color_scheme=(light|dark)(?:;|$)/);var s=m?m[1]:null;if(!s){try{s=localStorage.getItem('ev:color-scheme')}catch(e){}}if(s!=='light')document.documentElement.classList.add('dark')})();
