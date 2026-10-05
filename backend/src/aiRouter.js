const SKILL_TAXONOMY = [
  {
    id: "electrical",
    label: "Electrical",
    audience: ["electrician", "mechanic", "appliance repair", "electrical basics"],
    keywords: ["fan", "switch", "wire", "wiring", "light", "bulb", "socket", "mcb", "inverter", "motor", "electric", "electrical", "appliance", "cooler"]
  },
  {
    id: "carpentry",
    label: "Carpentry",
    audience: ["carpenter", "woodwork", "furniture repair", "basic repairs"],
    keywords: ["wood", "door", "hinge", "cabinet", "table", "chair", "shelf", "furniture", "carpenter", "polish", "plywood"]
  },
  {
    id: "plumbing",
    label: "Plumbing",
    audience: ["plumber", "pipe repair", "basic repairs"],
    keywords: ["tap", "faucet", "pipe", "leak", "sink", "flush", "toilet", "drain", "water", "plumbing", "geyser"]
  },
  {
    id: "cleaning",
    label: "Cleaning",
    audience: ["cleaning", "home organization"],
    keywords: ["cleaning", "dust", "mop", "kitchen", "bathroom", "deep clean", "sofa clean"]
  },
  {
    id: "delivery",
    label: "Delivery",
    audience: ["delivery", "errands", "driving"],
    keywords: ["deliver", "delivery", "pickup", "parcel", "carton", "move", "shift", "carry", "drop"]
  },
  {
    id: "design",
    label: "Design",
    audience: ["web design", "graphic design", "poster design", "resume review"],
    keywords: ["poster", "logo", "website", "web", "design", "menu", "resume", "portfolio", "social media", "instagram"]
  },
  {
    id: "tutoring",
    label: "Tutoring",
    audience: ["spoken english", "math tutoring", "music lessons", "guitar"],
    keywords: ["teach", "learn", "tuition", "tutor", "english", "guitar", "class", "lesson", "homework"]
  },
  {
    id: "care",
    label: "Care",
    audience: ["childcare", "elder care", "pet care"],
    keywords: ["child", "baby", "elder", "care", "sitter", "babysit", "patient", "school pickup"]
  }
];

function clean(value) {
  return String(value || "").toLowerCase();
}

function userSkillText(user) {
  return [
    user.headline,
    user.bio,
    user.skillsTeach,
    user.skillsLearn
  ].flat().map(clean).join(" ");
}

function inferJobSignals(job) {
  const haystack = [job.title, job.category, job.description].map(clean).join(" ");

  const matches = SKILL_TAXONOMY.map((group) => {
    const keywordHits = group.keywords.filter((keyword) => haystack.includes(keyword));
    const categoryHit = clean(job.category).includes(group.label.toLowerCase()) ? 1 : 0;
    return {
      id: group.id,
      label: group.label,
      audience: group.audience,
      score: (keywordHits.length * 2) + categoryHit,
      keywords: keywordHits
    };
  })
    .filter((group) => group.score > 0)
    .sort((a, b) => b.score - a.score);

  const primary = matches[0] || {
    id: "general",
    label: job.category || "General",
    audience: [job.category || "general helper"],
    score: 1,
    keywords: []
  };

  return {
    primaryCategory: primary.label,
    tags: [...new Set(matches.flatMap((match) => [match.label, ...match.audience]))].slice(0, 10),
    keywords: [...new Set(matches.flatMap((match) => match.keywords))].slice(0, 10),
    matches
  };
}

function suggestBudget(signals, draft = {}) {
  const ranges = {
    Electrical: [700, 1800],
    Carpentry: [900, 2400],
    Plumbing: [650, 1700],
    Cleaning: [500, 1600],
    Delivery: [250, 900],
    Design: [900, 3500],
    Tutoring: [400, 1500],
    Care: [700, 2200],
    General: [400, 1400]
  };
  const [min, max] = ranges[signals.primaryCategory] || ranges.General;
  const urgent = clean(draft.urgency).includes("today") || clean(draft.urgency).includes("urgent");
  const adjustedMin = urgent ? Math.round(min * 1.15) : min;
  const adjustedMax = urgent ? Math.round(max * 1.2) : max;
  const midpoint = Math.round((adjustedMin + adjustedMax) / 2 / 50) * 50;

  return {
    min: adjustedMin,
    max: adjustedMax,
    recommended: midpoint,
    note: urgent ? "Urgent tasks usually need a slightly higher budget." : "Based on similar local task categories."
  };
}

function scoreJobForUser(job, user) {
  const signals = job.ai || inferJobSignals(job);
  const profile = userSkillText(user);
  const directText = [job.title, job.category, job.description].map(clean).join(" ");
  let score = 0;
  const reasons = [];

  for (const tag of signals.tags || []) {
    if (profile.includes(clean(tag))) {
      score += 8;
      reasons.push(`Matches ${tag}`);
    }
  }

  for (const skill of user.skillsTeach || []) {
    const normalizedSkill = clean(skill);
    if (!normalizedSkill) continue;
    if (directText.includes(normalizedSkill)) {
      score += 10;
      reasons.push(`Uses your ${skill} skill`);
    }
  }

  if (user.location && job.location && clean(user.location) === clean(job.location)) {
    score += 3;
    reasons.push("Nearby");
  }

  if (clean(job.urgency).includes("today") || clean(job.urgency).includes("urgent")) {
    score += 2;
  }

  return {
    score,
    priority: score >= 14 ? "high" : score >= 8 ? "good" : "low",
    reasons: [...new Set(reasons)].slice(0, 3),
    signals
  };
}

function rankJobsForUser(jobs, user) {
  return jobs
    .map((job) => ({
      ...job,
      aiMatch: scoreJobForUser(job, user)
    }))
    .sort((a, b) => {
      const scoreDiff = b.aiMatch.score - a.aiMatch.score;
      if (scoreDiff !== 0) return scoreDiff;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
}

function buildJobNotifications(job, users) {
  return users
    .filter((user) => user.id !== job.createdBy)
    .map((user) => ({
      user,
      match: scoreJobForUser(job, user)
    }))
    .filter(({ match }) => match.score >= 8)
    .sort((a, b) => b.match.score - a.match.score)
    .slice(0, 8)
    .map(({ user, match }) => ({
      id: `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      userId: user.id,
      type: "job-match",
      title: `${match.signals.primaryCategory} task near you`,
      body: `${job.title} is a ${match.priority === "high" ? "top" : "good"} match for your skills.`,
      link: `#/jobs/${job.id}`,
      read: false,
      createdAt: new Date().toISOString(),
      meta: {
        jobId: job.id,
        score: match.score,
        reasons: match.reasons,
        category: match.signals.primaryCategory
      }
    }));
}

function skillSuggestionsForUser(currentUser, users) {
  const matches = users.filter((user) => user.id !== currentUser.id);
  const wanted = new Set((currentUser.skillsLearn || []).map(clean));

  return matches
    .flatMap((user) => (user.skillsTeach || []).map((skill) => ({ skill, user })))
    .filter(({ skill }) => wanted.has(clean(skill)))
    .slice(0, 6)
    .map(({ skill, user }) => ({
      skill,
      teacher: {
        id: user.id,
        name: user.name,
        location: user.location
      },
      reason: `${user.name} can teach ${skill} without money, through a skill swap.`
    }));
}

function previewTaskRoute(draft, currentUser, users) {
  const job = {
    id: "preview",
    title: draft.title,
    category: draft.category || "General",
    description: draft.description,
    budget: Number(draft.budget || 0),
    location: draft.location || currentUser.location,
    urgency: draft.urgency || "Flexible",
    createdBy: currentUser.id,
    createdAt: new Date().toISOString()
  };
  const ai = inferJobSignals(job);
  const routedJob = { ...job, ai };
  const recipients = users
    .filter((user) => user.id !== currentUser.id)
    .map((user) => ({
      user,
      match: scoreJobForUser(routedJob, user)
    }))
    .filter(({ match }) => match.score >= 8)
    .sort((a, b) => b.match.score - a.match.score)
    .slice(0, 5)
    .map(({ user, match }) => ({
      user: {
        id: user.id,
        name: user.name,
        headline: user.headline,
        location: user.location,
        avatarColor: user.avatarColor,
        skillsTeach: user.skillsTeach
      },
      score: match.score,
      priority: match.priority,
      reasons: match.reasons
    }));
  const budget = suggestBudget(ai, draft);
  const providedBudget = Number(draft.budget || 0);

  return {
    ai,
    confidence: Math.min(99, 54 + ((ai.matches?.[0]?.score || 1) * 9)),
    suggestedBudget: budget,
    budgetStatus: providedBudget
      ? providedBudget < budget.min ? "low" : providedBudget > budget.max ? "high" : "healthy"
      : "missing",
    audience: ai.tags.slice(0, 5),
    recipients,
    routeSummary: recipients.length
      ? `${recipients.length} relevant member${recipients.length > 1 ? "s" : ""} would be prioritized.`
      : "No strong recipients yet. Add clearer task details or choose a category."
  };
}

module.exports = {
  inferJobSignals,
  scoreJobForUser,
  rankJobsForUser,
  buildJobNotifications,
  skillSuggestionsForUser,
  previewTaskRoute
};
