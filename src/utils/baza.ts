// Današnja področja iz Supabase (funkcija danasnja_podrocja v supabase/streznik-igra.sql).
// Besedila vprašanj in odgovori niso javni – igra dobi vsako vprašanje šele, ko je na vrsti.
// Naslov in javni ključ prideta iz .env (EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY).
import { useCallback, useEffect, useState } from 'react';

/** Področje enega današnjega vprašanja, npr. { mesto: 1, podrocje: 'Glasbeniki sveta', slovenija: false }. */
export type Podrocje = { mesto: number; podrocje: string; slovenija: boolean };

const URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
const KLJUC = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export async function naloziPodrocja(): Promise<Podrocje[]> {
  if (!URL || !KLJUC) throw new Error('Baza ni nastavljena – izpolni .env (glej .env.example).');
  const r = await fetch(`${URL}/rest/v1/rpc/danasnja_podrocja`, {
    method: 'POST',
    // novi ključi (sb_publishable_…) gredo samo v apikey, stari anon (JWT) tudi v Authorization
    headers: {
      apikey: KLJUC,
      'Content-Type': 'application/json',
      ...(KLJUC.startsWith('sb_') ? {} : { Authorization: `Bearer ${KLJUC}` }),
    },
    body: '{}',
  });
  if (!r.ok) throw new Error(`Baza: ${r.status} ${await r.text()}`);
  return (await r.json()) as Podrocje[];
}

/** React hook: { podrocja, napaka, nalaganje, znova }. */
export function usePodrocja() {
  const [podrocja, setPodrocja] = useState<Podrocje[]>([]);
  const [napaka, setNapaka] = useState<string | null>(null);
  const [nalaganje, setNalaganje] = useState(true);

  const nalozi = useCallback(() => {
    setNalaganje(true);
    setNapaka(null);
    naloziPodrocja()
      .then(setPodrocja)
      .catch((e: Error) => setNapaka(e.message))
      .finally(() => setNalaganje(false));
  }, []);

  useEffect(nalozi, [nalozi]);
  return { podrocja, napaka, nalaganje, znova: nalozi };
}
