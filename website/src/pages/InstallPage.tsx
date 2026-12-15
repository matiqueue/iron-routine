import { useState } from 'react';
import {
  Apple,
  ArrowUpRight,
  Check,
  CheckSquare,
  Clock,
  Code2,
  Copy,
  Download,
  GitBranch,
  Laptop,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Store,
  Terminal,
} from 'lucide-react';
import {
  ANDROID_STEPS,
  APK_DOWNLOAD_URL,
  APP_STORE_URL,
  APP_VERSION,
  GITHUB_REPO,
  IOS_CHECKLIST,
  IOS_COMMANDS,
  PlatformTab,
  RELEASES_URL,
} from '../data/websiteContent';
import { useRouter } from '../utils/router';
import { Reveal } from '../components/Reveal';
import { useLiveReleases } from '../hooks/useLiveReleases';

type DownloadChannel = 'official' | 'dev';

export function InstallPage() {
  const { platformHint } = useRouter();
  const liveReleases = useLiveReleases();
  const [channel, setChannel] = useState<DownloadChannel>('official');
  const [devPlatform, setDevPlatform] = useState<PlatformTab>(platformHint);
  const [copiedAll, setCopiedAll] = useState(false);
  const [checkedSteps, setCheckedSteps] = useState<string[]>(['mac']);

  const toggleChecklist = (id: string) => {
    setCheckedSteps((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(IOS_COMMANDS.join('\n'));
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // Clipboard blocked on non-HTTPS origins
    }
  };

  return (
    <div className="animate-page-enter">
      {/* HEADER + CHANNEL SWITCHER (OFICJALNE vs DEV) */}
      <section className="border-b border-hairline bg-black py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <div className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-400">
                POBIERANIE • IRON ROUTINE {liveReleases.appStoreVersion || APP_VERSION}
              </div>
              <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                Pobierz Iron Routine oficjalnie ze sklepu lub jako deweloper.
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-zinc-400 sm:text-base">
                Na iPhonie aplikację pobierasz bezpośrednio z{' '}
                <span className="font-semibold text-white">Apple App Store</span> — z automatycznymi
                aktualizacjami, Dynamic Island i Apple Health. Dla programistów i użytkowników
                Androida (zanim pojawi się Google Play) udostępniamy też ścieżkę{' '}
                <span className="font-semibold text-white">Dev</span> (Xcode + paczka{' '}
                <code className="font-mono text-zinc-200">.APK</code> z GitHub Releases).
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Wybór ścieżki pobierania"
              className="inline-flex rounded-2xl border border-hairline bg-surface p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'official'}
                onClick={() => setChannel('official')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                  channel === 'official'
                    ? 'bg-white text-black'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Store className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Oficjalne (Sklepy)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'dev'}
                onClick={() => setChannel('dev')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                  channel === 'dev'
                    ? 'bg-white text-black'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Jako Dev (Xcode / APK)</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* MAIN CONTENT */}
      <section className="bg-black py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          {channel === 'official' ? (
            <Reveal>
              <div className="space-y-8">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  {/* OFFICIAL #1: APPLE APP STORE (LIVE) */}
                  <div className="mobile-card relative flex flex-col justify-between overflow-hidden rounded-[28px] border border-emerald-500/35 p-7 sm:p-9">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-emerald-500/15 blur-3xl"
                    />
                    <div className="relative">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-black">
                          <Apple className="h-6 w-6" aria-hidden="true" />
                        </div>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          APP STORE • {liveReleases.appStoreVersion}
                        </span>
                      </div>

                      <h2 className="mt-6 font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                        Apple App Store
                      </h2>
                      <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                        Oficjalna wersja na iPhone (iOS). Instalujesz jednym dotknięciem bez kabla,
                        bez Maca i bez Xcode — z pełnym wsparciem Live Activities (Dynamic Island),
                        Apple Health, Siri Shortcuts oraz Sign in with Apple.
                      </p>

                      <ul className="mt-5 space-y-2 text-xs text-zinc-300">
                        <li className="flex items-center gap-2">
                          <Sparkles className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          <span>Automatyczne aktualizacje z App Store (bez 7-dniowego wygasania)</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          <span>Zweryfikowane przez Apple App Review · 100% darmowe, bez reklam</span>
                        </li>
                      </ul>
                    </div>

                    <div className="relative mt-8 flex flex-wrap items-center gap-3 pt-6 border-t border-hairline">
                      <a
                        href={APP_STORE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-12 flex-1 items-center justify-center gap-2.5 rounded-2xl bg-white px-6 text-sm font-extrabold tracking-tight text-black transition-all hover:bg-zinc-200 active:scale-[0.98]"
                      >
                        <Apple className="h-4 w-4" aria-hidden="true" />
                        <span>Pobierz z App Store</span>
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  {/* OFFICIAL #2: GOOGLE PLAY STORE (COMING SOON) */}
                  <div className="mobile-card relative flex flex-col justify-between overflow-hidden rounded-[28px] p-7 sm:p-9">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-hairline bg-elevated text-zinc-200">
                          <Smartphone className="h-6 w-6" aria-hidden="true" />
                        </div>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/12 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          COMING SOON
                        </span>
                      </div>

                      <h2 className="mt-6 font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                        Google Play Store
                      </h2>
                      <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                        Oficjalne wydanie w sklepie Google Play dla systemu Android jest w trakcie
                        przygotowania i pojawi się wkrótce. Do tego czasu użytkownicy Androida mogą
                        pobrać podpisany plik <code className="font-mono text-zinc-200">.APK</code>{' '}
                        prosto z sekcji <span className="font-semibold text-white">Jako Dev</span>.
                      </p>

                      <ul className="mt-5 space-y-2 text-xs text-zinc-400">
                        <li className="flex items-center gap-2">
                          <Clock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                          <span>Status: przygotowanie do publikacji w Google Play (Coming Soon)</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Download className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                          <span>Pełna wersja Android działa już teraz przez oficjalny plik .APK z GitHub</span>
                        </li>
                      </ul>
                    </div>

                    <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-hairline pt-6">
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        className="inline-flex h-12 flex-1 cursor-not-allowed items-center justify-center gap-2 rounded-2xl border border-hairline bg-elevated/70 px-5 text-sm font-bold text-zinc-500"
                      >
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        <span>Google Play — Coming Soon</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDevPlatform('android');
                          setChannel('dev');
                        }}
                        className="inline-flex h-12 items-center gap-2 rounded-2xl border border-zinc-700 bg-surface px-4 text-xs font-bold text-white transition-colors hover:border-white hover:bg-elevated"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pobierz .APK (Dev)</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* SUBTLE BANNER TO DEV MODE */}
                <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-hairline bg-surface/60 px-6 py-5 sm:flex-row sm:items-center">
                  <div>
                    <div className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-400">
                      OPEN-SOURCE & DEVELOPER BUILDS
                    </div>
                    <p className="mt-1 text-sm text-zinc-300">
                      Chcesz zbudować aplikację ręcznie w Xcode ze źródeł albo pobrać gotowy plik{' '}
                      <code className="font-mono text-white">.APK</code> z GitHub Releases?
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChannel('dev')}
                    className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-zinc-700 bg-black px-4 text-xs font-bold text-white transition-colors hover:border-white"
                  >
                    <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Przejdź do sekcji Dev</span>
                  </button>
                </div>
              </div>
            </Reveal>
          ) : (
            <Reveal>
              <div className="space-y-6">
                {/* DEV PLATFORM SUB-SWITCHER */}
                <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-400">
                      TRYB DEWELOPERSKI • GITHUB & XCODE
                    </div>
                    <p className="mt-1 text-sm text-zinc-400">
                      Wybierz platformę dla instalacji ze źródeł (Xcode) lub sideloadu paczki z
                      GitHub Releases (.APK).
                    </p>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Wybór systemu operacyjnego w trybie Dev"
                    className="inline-flex rounded-2xl border border-hairline bg-surface p-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={devPlatform === 'ios'}
                      onClick={() => setDevPlatform('ios')}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                        devPlatform === 'ios'
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Apple className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>iPhone (Xcode)</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={devPlatform === 'android'}
                      onClick={() => setDevPlatform('android')}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                        devPlatform === 'android'
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Android (GitHub .APK)</span>
                    </button>
                  </div>
                </div>

                <div className="mobile-card rounded-[28px] p-6 sm:p-10">
                  {devPlatform === 'android' ? (
                    <div className="space-y-8">
                      <div className="flex flex-col items-start justify-between gap-6 border-b border-hairline pb-8 sm:flex-row sm:items-center">
                        <div>
                          <h2 className="font-display text-2xl font-bold text-white">
                            Sideload gotowego pliku .APK z GitHub Releases
                          </h2>
                          <p className="mt-1.5 text-sm text-zinc-400">
                            Bez sklepu Google Play, bez konta Google i z pełną obsługą Health
                            Connect oraz alarmów.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-3">
                          <a
                            href={liveReleases.latestApkUrl || APK_DOWNLOAD_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-5 text-xs font-bold text-black transition-all hover:bg-zinc-200 active:scale-[0.98]"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                            <span>
                              Pobierz {liveReleases.latestApkVersion} (.apk
                              {liveReleases.latestApkSizeMb
                                ? ` · ${liveReleases.latestApkSizeMb} MB`
                                : ''}
                              )
                            </span>
                          </a>
                          <a
                            href={liveReleases.latestReleaseUrl || RELEASES_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-11 items-center rounded-xl border border-hairline bg-elevated px-4 text-xs font-semibold text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white"
                          >
                            Wszystkie wydania
                          </a>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        {ANDROID_STEPS.map((item) => (
                          <div
                            key={item.step}
                            className="rounded-2xl border border-hairline bg-black p-5"
                          >
                            <span className="font-mono text-xs font-bold text-zinc-400">
                              KROK {item.step}
                            </span>
                            <h3 className="mt-2 font-display text-base font-bold text-white">
                              {item.title}
                            </h3>
                            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                              {item.detail}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-8">
                      <div className="flex flex-col items-start justify-between gap-4 border-b border-hairline pb-6 sm:flex-row sm:items-center">
                        <div>
                          <div className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-300">
                            <Laptop className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                            <span>ŚCIEŻKA DEWELOPERSKA • MAC + XCODE + TRYB DEWELOPERA</span>
                          </div>
                          <h2 className="mt-2 font-display text-2xl font-bold text-white">
                            Kompilacja iOS ze źródeł (Xcode / Personal Team)
                          </h2>
                          <p className="mt-1.5 text-sm text-zinc-400">
                            Dla zwykłych użytkowników polecamy{' '}
                            <a
                              href={APP_STORE_URL}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-white underline decoration-zinc-600 underline-offset-4 hover:decoration-white"
                            >
                              oficjalny App Store
                            </a>
                            . Poniższa checklista służy do budowania własnej kopii lokalnie z
                            repozytorium GitHub.
                          </p>
                        </div>
                        <a
                          href={GITHUB_REPO}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-hairline bg-elevated px-4 text-xs font-semibold text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white"
                        >
                          <GitBranch className="h-3.5 w-3.5" />
                          <span>Kod na GitHubie</span>
                        </a>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {IOS_CHECKLIST.map((item) => {
                          const done = checkedSteps.includes(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => toggleChecklist(item.id)}
                              className={`flex items-start gap-3.5 rounded-2xl border p-5 text-left transition-all ${
                                done
                                  ? 'border-white/70 bg-elevated'
                                  : 'border-hairline bg-black hover:border-zinc-600'
                              }`}
                            >
                              <div className="mt-0.5 shrink-0 text-white">
                                {done ? (
                                  <CheckSquare className="h-4 w-4" />
                                ) : (
                                  <Square className="h-4 w-4 text-zinc-600" />
                                )}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <ShieldCheck className="h-3.5 w-3.5 text-zinc-400" />
                                  <h3 className="font-display text-sm font-bold text-white">
                                    {item.title}
                                  </h3>
                                </div>
                                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                                  {item.detail}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="overflow-hidden rounded-2xl border border-hairline bg-black">
                        <div className="flex items-center justify-between border-b border-hairline bg-elevated px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                            <span className="ml-2 inline-flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
                              <Terminal className="h-3 w-3" aria-hidden="true" />
                              zsh : iron-routine
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyAll}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-2.5 py-1 font-mono text-[11px] font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white"
                          >
                            {copiedAll ? (
                              <>
                                <Check className="h-3 w-3 text-white" aria-hidden="true" />
                                <span>Skopiowano</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                <span>Kopiuj komendy</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="space-y-2.5 p-5 font-mono text-xs leading-relaxed text-zinc-200">
                          {IOS_COMMANDS.map((cmd, idx) => (
                            <div key={cmd} className="flex items-start gap-3">
                              <span className="select-none text-zinc-500">0{idx + 1}$</span>
                              <code className="break-all text-zinc-200">{cmd}</code>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Reveal>
          )}

          {/* LIVE RECENT RELEASES FEED (AUTOMATICALLY SYNCED FROM GITHUB RELEASES) */}
          {liveReleases.recentReleases.length > 0 && (
            <Reveal>
              <div className="mt-10 rounded-[28px] border border-hairline bg-surface/50 p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-5">
                  <div>
                    <div className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-400">
                      LIVE SYNC • GITHUB RELEASES & APP STORE
                    </div>
                    <h2 className="mt-1 font-display text-xl font-bold text-white">
                      Ostatnie wydania Iron Routine
                    </h2>
                  </div>
                  <a
                    href={RELEASES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-black px-3.5 py-2 text-xs font-semibold text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white"
                  >
                    <span>Pełna historia wydań</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                  {liveReleases.recentReleases.slice(0, 3).map((rel, idx) => (
                    <a
                      key={rel.tag}
                      href={rel.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex flex-col justify-between rounded-2xl border border-hairline bg-black p-5 transition-colors hover:border-zinc-600"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-extrabold text-white">
                            {rel.tag}
                          </span>
                          {idx === 0 && (
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                              LATEST
                            </span>
                          )}
                        </div>
                        {rel.publishedAt && (
                          <div className="mt-1 font-mono text-[11px] text-zinc-500">
                            {new Date(rel.publishedAt).toLocaleDateString('pl-PL')}
                          </div>
                        )}
                        <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-zinc-400">
                          {rel.notes
                            .replace(/^#+\s*/gm, '')
                            .replace(/\*\*/g, '')
                            .slice(0, 180) || 'Aktualizacja stabilności i nowych funkcji.'}
                        </p>
                      </div>
                      <div className="mt-4 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-zinc-300 group-hover:text-white">
                        <span>Zobacz szczegóły</span>
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            </Reveal>
          )}
        </div>
      </section>
    </div>
  );
}
