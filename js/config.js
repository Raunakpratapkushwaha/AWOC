/* ------------------------------------------------------------------
   AWoC 2027 — site config
   Edit the links and dates here; the rest of the site reads from this.
   ------------------------------------------------------------------ */
window.AWOC = {
  // Replace with the real Unstop listing once it is live (12 Dec 2026)
  registerUrl: "https://unstop.com",
  discordUrl: "#",            // Discord invite link
  googleSheetUrl: "#",        // optional: view-only link to the live Google Sheet (shown on /admin)
  sponsorEmail: "awoc@example.com", // sponsor / contact email
  // Tracking system (Supabase): PLACEHOLDERS until the project exists. See BACKEND.md.
  // The anon key is meant to be public; row-level security in the database protects the data.
  supabaseUrl: "https://ydtivlzcqzmwyehunyly.supabase.co",       // e.g. "https://abcdefghijklmnop.supabase.co"
  supabaseAnonKey: "sb_publishable_lDHEsNKcU38oIdTrJDWDuQ_vb2v-hU1",   // the project's anon / publishable key

  social: {
    linkedin: "https://www.linkedin.com/company/abes-acm/",
    linkedinAcmw: "https://www.linkedin.com/company/acm-w-abesec",
    instagram: "#",   // PLACEHOLDER: not given yet; the link stays hidden while it's "#"
    github: "https://github.com/acm-abes"
  },

  // The meadow photo behind the page, and where things are in it (in photo pixels).
  // To use a different photo, replace assets/meadow.jpg and update these numbers.
  photo: {
    src: "assets/meadow.jpg",
    hiSrc: "assets/meadow@2x.jpg",     // 2x copy (5376 x 3024) for large / Retina screens
    w: 2688, h: 1512,                 // size of meadow.jpg; all numbers below are in these pixels
    screen: [1212, 1013, 1489, 1215], // the computer's screen: left, top, right, bottom
    screenRadius: 8,
    focus: [1344, 1166],              // centre of the computer
    computerWidth: 365
  },

  // All times are IST (+05:30)
  dates: {
    registrationOpens: "2026-12-12T00:00:00+05:30",
    registrationCloses: "2027-01-31T23:59:59+05:30",
    codingStarts: "2027-02-01T00:00:00+05:30",
    codingEnds: "2027-02-28T23:59:59+05:30",
    loginOpens: "2027-01-25T00:00:00+05:30",       // sign-in opens with onboarding
    freeze: "2027-03-01T00:00:00+05:30",           // leaderboard freeze; Track B submissions close
    disputesClose: "2027-03-07T23:59:59+05:30"
  },

  // Timeline phases (start/end are inclusive dates, IST)
  phases: [
    { name: "Groundwork", when: "Now – 11 Dec 2026", start: "2026-11-01", end: "2026-12-11",
      what: "Sponsor outreach, repo and project curation, mentor recruitment, Discord and leaderboard tooling." },
    { name: "Launch", when: "12 Dec 2026", start: "2026-12-12", end: "2026-12-12",
      what: "Public announcement. The Unstop listing goes live." },
    { name: "Registration", when: "12 Dec 2026 – 31 Jan 2027", start: "2026-12-12", end: "2027-01-31",
      what: "Register on Unstop. From 25 Jan, sign in here with GitHub to link your registration." },
    { name: "Onboarding", when: "25 – 31 Jan 2027", start: "2027-01-25", end: "2027-01-31",
      what: "Sign-in with GitHub opens on this site, Discord invites, Git & GitHub workshop, rules published." },
    { name: "Coding period", when: "1 – 28 Feb 2027", start: "2027-02-01", end: "2027-02-28",
      what: "Claim issues with /assign, open and merge PRs, two mentorship sessions a week, and a leaderboard updated after each review pass." },
    { name: "Mini hackathon", when: "15 – 16 Feb 2027", start: "2027-02-15", end: "2027-02-16",
      what: "A 3-hour online showcase: pitch and demo what you’ve built." },
    { name: "Evaluation", when: "1 – 7 Mar 2027", start: "2027-03-01", end: "2027-03-07",
      what: "Leaderboard freezes on 1 Mar, final mentor review, disputes raised on your dashboard by 7 Mar." },
    { name: "Closing", when: "~14 Mar 2027", start: "2027-03-14", end: "2027-03-14",
      what: "Results, certificates and prizes." }
  ]
};
