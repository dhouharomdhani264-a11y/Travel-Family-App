"use client";

import { useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plane, Check, X, Plus, LogOut, Users, Trash2, RotateCcw, MapPin, Calendar, Wallet, ImagePlus,
} from "lucide-react";
import { supabase } from "../lib/supabase";

const slug = (s) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const toEmail = (f, l) => `${slug(f)}.${slug(l)}@famille-voyages.app`;
const fmt = (v) => (Array.isArray(v) ? v.join(", ") : v ?? "");

async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.8));
    return blob || file;
  } catch {
    return file;
  }
}

export default function Home() {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ first: "", last: "", password: "", code: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [trips, setTrips] = useState([]);
  const [votes, setVotes] = useState([]);
  const [members, setMembers] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [files, setFiles] = useState([]);
  const [tf, setTf] = useState({
    country_name: "", country_code: "", cities: "", departure: "", return_at: "", budget: "", note: "",
  });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    const [t, v, m] = await Promise.all([
      supabase.from("trips").select("*").order("created_at", { ascending: false }),
      supabase.from("votes").select("*"),
      supabase.from("profiles").select("id, first_name, last_name"),
    ]);
    if (t.error) setError("Chargement impossible : " + t.error.message);
    setTrips(t.data || []);
    setVotes(v.data || []);
    setMembers(m.data || []);
  }, []);

  useEffect(() => {
    if (!session) return;
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [session, load]);

  async function submitAuth(e) {
    e.preventDefault();
    setError("");
    const first = form.first.trim();
    const last = form.last.trim();
    if (!slug(first) || !slug(last)) return setError("Entrez votre prénom et votre nom.");
    if (form.password.length < 6) return setError("Le mot de passe doit avoir au moins 6 caractères.");
    setBusy(true);
    const email = toEmail(first, last);
    if (mode === "signup") {
      const { error: err } = await supabase.auth.signUp({
        email,
        password: form.password,
        options: {
          data: { first_name: first, last_name: last, invite_code: form.code.trim() },
        },
      });
      if (err) {
        setError(
          err.message.includes("already")
            ? "Ce prénom et ce nom sont déjà inscrits. Connectez-vous."
            : "Inscription impossible : code d'invitation invalide ou nom déjà utilisé."
        );
      }
    } else {
      const { error: err } = await supabase.auth.signInWithPassword({ email, password: form.password });
      if (err) setError("Prénom, nom ou mot de passe incorrect.");
    }
    setBusy(false);
  }

  function pickFiles(e) {
    const list = Array.from(e.target.files || []).slice(0, 5);
    setFiles(list);
  }

  async function addTrip(e) {
    e.preventDefault();
    setError("");
    if (!tf.country_name.trim()) return setError("Indiquez le pays ou la destination.");
    setBusy(true);

    const urls = [];
    for (let i = 0; i < files.length; i++) {
      const blob = await shrink(files[i]);
      const path = `${session.user.id}/${Date.now()}-${i}.jpg`;
      const { error: upErr } = await supabase.storage
        .from("photos")
        .upload(path, blob, { contentType: blob.type || "image/jpeg" });
      if (upErr) {
        setBusy(false);
        return setError("Envoi de la photo impossible : " + upErr.message);
      }
      urls.push(supabase.storage.from("photos").getPublicUrl(path).data.publicUrl);
    }

    const row = {
      author_id: session.user.id,
      country_name: tf.country_name.trim(),
      country_code: (tf.country_code.trim() || "XX").toUpperCase().slice(0, 2),
      cities: tf.cities.trim()
        ? tf.cities.split(",").map((c) => c.trim()).filter(Boolean)
        : null,
      departure: tf.departure || null,
      return_at: tf.return_at || null,
      budget: tf.budget ? Number(tf.budget) : null,
      note: tf.note.trim() || null,
      photos: urls,
    };
    const { error: err } = await supabase.from("trips").insert(row);
    setBusy(false);
    if (err) return setError("Ajout impossible : " + err.message);
    setTf({ country_name: "", country_code: "", cities: "", departure: "", return_at: "", budget: "", note: "" });
    setFiles([]);
    setShowForm(false);
    load();
  }

  async function vote(tripId, choice) {
    setError("");
    const { error: err } = await supabase
      .from("votes")
      .upsert(
        { trip_id: tripId, user_id: session.user.id, vote: choice === "accept" },
        { onConflict: "trip_id,user_id" }
      );
    if (err) setError("Vote impossible : " + err.message);
    load();
  }

  async function resetVotes(tripId) {
    const { error: err } = await supabase.rpc("reset_votes", { t: tripId });
    if (err) setError("Remise à zéro impossible : " + err.message);
    load();
  }

  async function removeTrip(tripId) {
    if (!confirm("Supprimer ce voyage ?")) return;
    const { error: err } = await supabase.from("trips").delete().eq("id", tripId);
    if (err) setError("Suppression impossible : " + err.message);
    load();
  }

  if (!ready) return null;

  const input =
    "w-full rounded-xl border border-amber-200 bg-white px-3 py-2 outline-none focus:ring-2 focus:ring-sun";
  const btn = "rounded-xl bg-sun px-4 py-2 font-semibold text-white active:scale-95 disabled:opacity-50";

  if (!session) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <div className="mb-6 flex items-center gap-3">
            <Plane className="h-9 w-9 text-sea" />
            <h1 className="text-3xl font-bold">Voyages en famille</h1>
          </div>
          <form onSubmit={submitAuth} className="space-y-3 rounded-2xl bg-white p-5 shadow">
            <div className="flex gap-2">
              {["login", "signup"].map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => { setMode(m); setError(""); }}
                  className={`flex-1 rounded-xl py-2 font-medium ${mode === m ? "bg-sea text-white" : "bg-slate-100"}`}
                >
                  {m === "login" ? "Connexion" : "Inscription"}
                </button>
              ))}
            </div>
            <input className={input} placeholder="Prénom" value={form.first}
              onChange={(e) => setForm({ ...form, first: e.target.value })} />
            <input className={input} placeholder="Nom" value={form.last}
              onChange={(e) => setForm({ ...form, last: e.target.value })} />
            <input className={input} type="password" placeholder="Mot de passe" value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })} />
            {mode === "signup" && (
              <input className={input} placeholder="Code d'invitation" value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })} />
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className={btn + " w-full"} disabled={busy}>
              {mode === "login" ? "Se connecter" : "Créer mon compte"}
            </button>
          </form>
        </motion.div>
      </main>
    );
  }

  const uid = session.user.id;
  const me = members.find((m) => m.id === uid);

  return (
    <main className="mx-auto max-w-2xl px-4 pb-20 pt-6">
      <header className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Plane className="h-7 w-7 text-sea" />
          <div>
            <h1 className="text-xl font-bold">Voyages en famille</h1>
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <Users className="h-3 w-3" /> {members.length} membre{members.length > 1 ? "s" : ""}
              {me ? ` · ${me.first_name}` : ""}
            </p>
          </div>
        </div>
        <button onClick={() => supabase.auth.signOut()} className="rounded-xl bg-white p-2 shadow" aria-label="Déconnexion">
          <LogOut className="h-5 w-5" />
        </button>
      </header>

      {error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <button onClick={() => setShowForm(!showForm)} className={btn + " mb-4 flex items-center gap-2"}>
        <Plus className="h-5 w-5" /> Proposer un voyage
      </button>

      <AnimatePresence>
        {showForm && (
          <motion.form
            onSubmit={addTrip}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mb-5 space-y-3 overflow-hidden rounded-2xl bg-white p-4 shadow"
          >
            <input className={input} placeholder="Pays ou destination" value={tf.country_name}
              onChange={(e) => setTf({ ...tf, country_name: e.target.value })} />
            <input className={input} placeholder="Code pays, 2 lettres (ex : IT)" maxLength={2} value={tf.country_code}
              onChange={(e) => setTf({ ...tf, country_code: e.target.value })} />
            <input className={input} placeholder="Villes (ex : Rome, Florence)" value={tf.cities}
              onChange={(e) => setTf({ ...tf, cities: e.target.value })} />
            <div className="flex gap-2">
              <input className={input} type="date" value={tf.departure}
                onChange={(e) => setTf({ ...tf, departure: e.target.value })} />
              <input className={input} type="date" value={tf.return_at}
                onChange={(e) => setTf({ ...tf, return_at: e.target.value })} />
            </div>
            <input className={input} type="number" placeholder="Budget (€)" value={tf.budget}
              onChange={(e) => setTf({ ...tf, budget: e.target.value })} />
            <textarea className={input} rows={3} placeholder="Note" value={tf.note}
              onChange={(e) => setTf({ ...tf, note: e.target.value })} />

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-amber-300 bg-amber-50 px-3 py-3 text-sm text-slate-700">
              <ImagePlus className="h-5 w-5 text-sea" />
              {files.length > 0 ? `${files.length} photo(s) choisie(s)` : "Ajouter des photos (5 maximum)"}
              <input type="file" accept="image/*" multiple className="hidden" onChange={pickFiles} />
            </label>

            <button className={btn} disabled={busy}>
              {busy ? "Envoi en cours..." : "Publier"}
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      {trips.length === 0 && (
        <p className="mt-10 text-center text-slate-500">Aucun voyage pour l'instant. Proposez le premier !</p>
      )}

      <div className="space-y-4">
        <AnimatePresence>
          {trips.map((t) => {
            const tv = votes.filter((v) => v.trip_id === t.id);
            const accepted = tv.filter((v) => v.vote === true).length;
            const refused = tv.filter((v) => v.vote === false).length;
            const mine = tv.find((v) => v.user_id === uid)?.vote;
            const author = members.find((m) => m.id === t.author_id);
            const validated = t.status === "validated";
            const photos = Array.isArray(t.photos) ? t.photos : [];
            return (
              <motion.article
                key={t.id}
                layout
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-2xl bg-white p-4 shadow"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-bold">
                      <MapPin className="h-5 w-5 text-sea" /> {t.country_name}
                    </h2>
                    {fmt(t.cities) && <p className="text-sm text-slate-600">{fmt(t.cities)}</p>}
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      validated ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {validated ? "Validé" : "En attente"}
                  </span>
                </div>

                {photos.length > 0 && (
                  <div className="mt-3 flex gap-2 overflow-x-auto">
                    {photos.map((u) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer" className="shrink-0">
                        <img src={u} alt="Photo du voyage" loading="lazy"
                          className="h-32 w-44 rounded-xl object-cover" />
                      </a>
                    ))}
                  </div>
                )}

                <div className="mt-2 flex flex-wrap gap-4 text-sm text-slate-600">
                  {(t.departure || t.return_at) && (
                    <span className="flex items-center gap-1">
                      <Calendar className="h-4 w-4" />
                      {String(t.departure || "").slice(0, 10)} → {String(t.return_at || "").slice(0, 10)}
                    </span>
                  )}
                  {t.budget != null && (
                    <span className="flex items-center gap-1">
                      <Wallet className="h-4 w-4" /> {t.budget} €
                    </span>
                  )}
                </div>
                {t.note && <p className="mt-2 text-sm">{t.note}</p>}
                <p className="mt-2 text-xs text-slate-400">
                  Proposé par {author ? author.first_name : "un membre"}
                </p>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    onClick={() => vote(t.id, "accept")}
                    className={`flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-medium ${
                      mine === true ? "bg-green-600 text-white" : "bg-green-50 text-green-700"
                    }`}
                  >
                    <Check className="h-4 w-4" /> J'accepte
                  </button>
                  <button
                    onClick={() => vote(t.id, "refuse")}
                    className={`flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-medium ${
                      mine === false ? "bg-red-600 text-white" : "bg-red-50 text-red-700"
                    }`}
                  >
                    <X className="h-4 w-4" /> Je refuse
                  </button>
                  {t.author_id === uid && (
                    <>
                      <button onClick={() => resetVotes(t.id)} className="ml-auto rounded-xl bg-slate-100 p-2" aria-label="Remettre les votes à zéro">
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      <button onClick={() => removeTrip(t.id)} className="rounded-xl bg-slate-100 p-2" aria-label="Supprimer">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>

                <p className="mt-2 text-xs text-slate-500">
                  {accepted}/{members.length} acceptent · {refused} refus
                  {members.length < 2 && " · il faut au moins 2 membres pour valider"}
                </p>
              </motion.article>
            );
          })}
        </AnimatePresence>
      </div>
    </main>
  );
}
