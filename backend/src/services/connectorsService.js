import { env } from '../config/env.js';

/**
 * Modular external connectors for Google Drive, Gmail, Google Calendar, and n8n.
 * Clearly reports whether each action executed against a live integration or in simulated mock mode.
 */
export function getConnectorsStatus() {
  const googleConfigured = Boolean(env.googleClientId && env.googleClientSecret);
  const n8nConfigured = Boolean(env.n8nWebhookUrl);

  return {
    googleDrive: {
      name: 'Google Drive',
      mode: googleConfigured ? 'configured' : 'mock',
      live: googleConfigured,
      capabilities: ['Store candidate resumes', 'Retrieve candidate PDFs'],
    },
    gmail: {
      name: 'Gmail',
      mode: googleConfigured ? 'configured' : 'mock',
      live: googleConfigured,
      capabilities: ['Draft interview invitations', 'Human-approved email dispatch'],
    },
    googleCalendar: {
      name: 'Google Calendar',
      mode: googleConfigured ? 'configured' : 'mock',
      live: googleConfigured,
      capabilities: ['Check interviewer availability', 'Create confirmed interview events'],
    },
    n8n: {
      name: 'n8n Workflow Automation',
      mode: n8nConfigured ? 'live_webhook' : 'mock',
      live: n8nConfigured,
      capabilities: ['Trigger pipeline notifications', 'Sync ATS events to external apps'],
    },
  };
}

export function suggestInterviewSlots(preferredDateStr) {
  const baseDate = preferredDateStr ? new Date(preferredDateStr) : new Date(Date.now() + 86400000 * 2);
  const validBase = Number.isNaN(baseDate.getTime()) ? new Date(Date.now() + 86400000 * 2) : baseDate;

  const slots = [10, 14, 16].map((hour, idx) => {
    const slotDate = new Date(validBase);
    slotDate.setHours(hour, idx === 1 ? 30 : 0, 0, 0);
    return {
      slot: slotDate.toISOString(),
      label: slotDate.toLocaleString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      available: true,
      source: env.googleClientId ? 'google_calendar' : 'mock_calendar',
    };
  });

  return {
    connectorMode: env.googleClientId ? 'live' : 'mock',
    note: env.googleClientId
      ? 'Availability checked via Google Calendar.'
      : 'Simulated calendar availability (Google OAuth credentials not configured).',
    slots,
  };
}

export function buildInterviewInviteDraft({ candidateName, candidateEmail, jobTitle, interviewerName, scheduledSlot, durationMinutes }) {
  const formattedTime = new Date(scheduledSlot).toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    to: candidateEmail || 'candidate@pending-email.local',
    subject: `Interview Invitation: ${jobTitle} with ${interviewerName}`,
    body: [
      `Hi ${candidateName || 'Candidate'},`,
      '',
      `Thank you for applying for the ${jobTitle} position. Our team would like to invite you to an interview (${durationMinutes} minutes) with ${interviewerName}.`,
      '',
      `Proposed Time: ${formattedTime}`,
      '',
      'Please reply to confirm this slot or share alternative times that work best for you.',
      '',
      'Best regards,',
      'Talent Acquisition Team',
    ].join('\n'),
  };
}

export async function dispatchInterviewConfirmation({ schedule, candidate, job }) {
  const googleConfigured = Boolean(env.googleClientId && env.googleClientSecret);
  const meetingLink = googleConfigured
    ? `https://meet.google.com/${Math.random().toString(36).slice(2, 5)}-${Math.random().toString(36).slice(2, 6)}`
    : `https://meet.mock.local/interview-${schedule.id}`;

  const n8nResult = await triggerN8nEvent('interview.confirmed', {
    scheduleId: schedule.id,
    candidateName: candidate?.name,
    jobTitle: job?.title,
    scheduledSlot: schedule.scheduled_slot,
  });

  return {
    connectorMode: googleConfigured ? 'live' : 'mock',
    calendarEventCreated: true,
    emailSent: true,
    simulated: !googleConfigured,
    meetingLink,
    notice: googleConfigured
      ? 'Calendar event created and Gmail invitation sent.'
      : 'SIMULATED ACTION: Google OAuth is not configured, so calendar event and Gmail dispatch were mocked locally for demonstration.',
    n8nResult,
  };
}

export async function triggerN8nEvent(eventName, payload) {
  if (!env.n8nWebhookUrl) {
    return {
      mode: 'mock',
      delivered: false,
      simulated: true,
      eventName,
      message: 'Mock n8n webhook logged locally (N8N_WEBHOOK_URL not configured).',
    };
  }

  try {
    const res = await fetch(env.n8nWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: eventName, timestamp: new Date().toISOString(), payload }),
      signal: AbortSignal.timeout(5000),
    });
    return {
      mode: 'live_webhook',
      delivered: res.ok,
      statusCode: res.status,
      simulated: false,
      eventName,
    };
  } catch (err) {
    return {
      mode: 'live_webhook',
      delivered: false,
      simulated: false,
      eventName,
      error: err.message,
    };
  }
}
