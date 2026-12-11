import { useEffect, useState } from 'react';
import { COUNTRIES, countryName, DESTINATIONS, destinationFor, type Profile } from '../profile.ts';
import { Sheet } from './Sheet.tsx';

export function ProfileSheet({ open, profile, onSave, onClose }: { open: boolean; profile: Profile; onSave: (p: Profile) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(profile);
  useEffect(() => {
    if (open) setDraft(profile);
  }, [open, profile]);

  const destination = destinationFor(draft.country);
  const countries = [...COUNTRIES].sort((a, b) => countryName(a).localeCompare(countryName(b)));

  return (
    <Sheet open={open} onClose={onClose} labelledBy="profile-title">
      <h2 id="profile-title">Where should the money go?</h2>
      <fieldset className="choices">
        <legend className="visually-hidden">Payout country</legend>
        {DESTINATIONS.map((d) => (
          <label key={d.country} className="choice">
            <input
              type="radio"
              name="country"
              checked={draft.country === d.country}
              onChange={() => setDraft({ ...draft, country: d.country, method: d.methods[0]!.method })}
            />
            <span className="choice-flag" aria-hidden>{d.flag}</span>
            <span className="choice-name">{countryName(d.country)}</span>
            <span className="choice-sub">{d.currency}</span>
          </label>
        ))}
      </fieldset>

      {destination.methods.length > 1 && (
        <fieldset className="segmented">
          <legend>How should it arrive?</legend>
          {destination.methods.map((m) => (
            <label key={m.method}>
              <input type="radio" name="method" checked={draft.method === m.method} onChange={() => setDraft({ ...draft, method: m.method })} />
              <span>{m.label}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="pair">
        <label className="field">
          <span>Where you live</span>
          <select value={draft.residence} onChange={(e) => setDraft({ ...draft, residence: e.target.value })}>
            {countries.map((c) => (
              <option key={c} value={c}>{countryName(c)}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Your citizenship</span>
          <select value={draft.citizenship} onChange={(e) => setDraft({ ...draft, citizenship: e.target.value })}>
            {countries.map((c) => (
              <option key={c} value={c}>{countryName(c)}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint">Providers differ in who they accept. This only decides which ones can pay you.</p>

      <button className="primary" onClick={() => onSave(draft)}>Done</button>
    </Sheet>
  );
}
