const invitations = {
  employee: [
    "I’d love to connect and hear about your experience there.",
    "I’d be glad to connect and learn about the engineering culture.",
    "I’d value your perspective on the team.",
  ],
  lead: [
    "I’d love to connect and learn what your team is working on.",
    "I’d be glad to connect and hear about your team’s priorities.",
    "I’d appreciate your perspective on the engineering work there.",
  ],
  hiring: [
    "I’d love to connect and learn more about the opening.",
    "I’d be glad to connect and introduce myself.",
    "I’d love to learn what you’re looking for in a candidate.",
  ],
};

const requests = {
  employee: [
    "If you think my background fits, would you be comfortable referring me?",
    "Would you be open to a referral if my experience looks relevant?",
    "If you feel I’d be a good fit, I’d appreciate a referral.",
  ],
  lead: [
    "If my experience fits your team’s needs, would you be open to referring me?",
    "If my background looks relevant to your team, I’d appreciate a referral.",
    "Would you feel comfortable referring me if my experience matches the team’s priorities?",
  ],
  hiring: [
    "Would you be open to considering me for the role?",
    "Would you be open to reviewing my resume for this position?",
    "If my background looks relevant, I’d welcome a conversation about the role.",
  ],
};

export function referralDrafts({ role, company, name, highlight, recipient, relationship }, batch = 0) {
  const greeting = `Hi ${name || "[Name]"},`;
  const position = `the ${role} role at ${company}`;
  const openings = [
    `I’m interested in ${position}.`,
    `I saw the ${role} opening at ${company} and wanted to reach out.`,
    `I’d like to apply for ${position}.`,
  ];
  const detail = highlight && !/[.!?]$/.test(highlight) ? highlight + "." : highlight;
  const isNew = relationship === "new";
  return openings.map((opening, index) => {
    const variant = (index + batch) % openings.length;
    const introduction = isNew ? "Thanks for connecting!" : "";
    const attachment = [
      "I’ve attached my resume for context.",
      "I’ve attached my resume.",
      "My resume is attached for reference.",
    ][variant];
    const message = [greeting, introduction, opening, detail, attachment, requests[recipient][variant],
      "Thank you for your time."].filter(Boolean).join(" ");
    if (!isNew) return { message };

    // Keep the invitation brief, even when the job title is long.
    const ask = invitations[recipient][variant];
    const invite = [
      [greeting, opening, detail, ask].filter(Boolean).join(" "),
      `${greeting} ${opening} ${ask}`,
      `${greeting} I’d love to connect about ${position}.`,
      `${greeting} I’m interested in the opening at ${company}. ${ask}`,
    ].find((note) => note.length <= 200);
    return { invite, message };
  });
}
