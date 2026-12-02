function number(value) {
  if (typeof value === 'string' && !/^\d+$/.test(value)) return 0;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

export async function reserveEventReference(db, eventId) {
  const sequence = db.collection('event_reference_state');
  const counter = sequence.doc('counter');
  const reservation = sequence.doc(`event-${eventId}`);
  const event = db.collection('events').doc(eventId);
  return db.runTransaction(async tx => {
    const [previous, published, state] = await tx.getAll(reservation, event, counter);
    const current = number(published.get('eventRef'));
    if (current) return current;
    const reserved = number(previous.get('eventRef'));
    if (reserved && state.exists) return reserved;

    let maximum = Math.max(1000, number(state.get('lastReference')));
    if (!state.exists) {
      // Only published event references are authoritative; a draft can supply arbitrary fields.
      const events = await tx.get(db.collection('events').select('eventRef'));
      for (const doc of events.docs) maximum = Math.max(maximum, number(doc.get('eventRef')));
    }
    const eventRef = maximum + 1;
    if (!Number.isSafeInteger(eventRef)) throw new Error('AD_REFERENCES_EXHAUSTED');
    tx.set(counter, { lastReference: eventRef });
    tx.create(reservation, { eventRef });
    return eventRef;
  });
}
