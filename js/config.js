/* ------------------------------------------------------------------
   AWoC 2027 — site config
   Edit the links and dates here; the rest of the site reads from this.
   ------------------------------------------------------------------ */
window.AWOC = {
  // Replace with the real Unstop listing once it is live (12 Dec 2026)
  registerUrl: "https://unstop.com",
  discordUrl: "#",            // Discord invite link
  sponsorEmail: "awoc@example.com", // sponsor / contact email
  social: {
    linkedin: "#",
    instagram: "#",
    x: "#",
    github: "#"
  },

  // The meadow photo behind the page, and where things are in it (in photo pixels).
  // To use a different photo, replace assets/meadow.jpg and update these numbers.
  photo: {
    src: "assets/meadow.jpg",
    hiSrc: "assets/meadow@2x.jpg",     // 2x copy (5696 x 1704) for large / Retina screens
    w: 2848, h: 852,                  // size of meadow.jpg; all numbers below are in these pixels
    screen: [1292, 385, 1608, 612],   // the computer's screen: left, top, right, bottom
    screenRadius: 12,
    focus: [1454, 555],               // centre of the computer
    computerWidth: 392
  },

  // All times are IST (+05:30)
  dates: {
    registrationOpens: "2026-12-12T00:00:00+05:30",
    registrationCloses: "2027-01-31T23:59:59+05:30",
    codingStarts: "2027-02-01T00:00:00+05:30",
    codingEnds: "2027-02-28T23:59:59+05:30"
  },

  // Timeline phases (start/end are inclusive dates, IST)
  phases: [
    { name: "Groundwork", when: "Now – 11 Dec 2026", start: "2026-11-01", end: "2026-12-11",
      what: "Sponsor outreach, repo and project curation, mentor recruitment, Discord and leaderboard tooling." },
    { name: "Launch", when: "12 Dec 2026", start: "2026-12-12", end: "2026-12-12",
      what: "Public announcement. The Unstop listing goes live." },
    { name: "Registration", when: "12 Dec 2026 – 31 Jan 2027", start: "2026-12-12", end: "2027-01-31",
      what: "Register on Unstop and link your GitHub username." },
    { name: "Onboarding", when: "25 – 31 Jan 2027", start: "2027-01-25", end: "2027-01-31",
      what: "Discord invites, Git & GitHub workshop, rules published, track allocation." },
    { name: "Coding period", when: "1 – 28 Feb 2027", start: "2027-02-01", end: "2027-02-28",
      what: "Issue drops, two mentorship sessions a week, the mini hackathon and a live leaderboard." },
    { name: "Evaluation", when: "1 – 7 Mar 2027", start: "2027-03-01", end: "2027-03-07",
      what: "Leaderboard freeze, final mentor review, disputes settled." },
    { name: "Closing", when: "~14 Mar 2027", start: "2027-03-14", end: "2027-03-14",
      what: "Results, certificates and prizes." }
  ]
};
