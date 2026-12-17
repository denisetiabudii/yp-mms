"use client";

import * as React from "react";
import { Laptop, Loader2, Smartphone, Tablet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { pendingPrimaryButton as primaryButton, pendingSecondaryButton as secondaryButton } from "@/components/ui/form-styles";

import type { FormState } from "./actions";
import { confirmEnrollmentAction, disableMfaAction, endDeviceAction, startEnrollmentAction, type Enrollment } from "./security-actions";

export type DeviceRow = { sessionId: string; label: string; device: string; signedInAt: string; current: boolean };

const initial: FormState = {};

function Message({ state }: { state: FormState }) {
  if (state.error) return <p role="alert" data-form-error className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state.success) return <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{state.success}</p>;

  return null;
}

function CodeField({ id }: { id: string }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">Kode 6 angka</label>
      <Input id={id} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className="max-w-40 text-center tracking-[0.4em]" />
    </div>
  );
}

export function TwoStepCard({ enabled }: { enabled: boolean }) {
  const [enrollment, setEnrollment] = React.useState<Enrollment | null>(null);
  const [starting, start] = React.useTransition();
  const [confirmState, confirm, confirming] = React.useActionState(confirmEnrollmentAction, initial);
  const [offState, off, turningOff] = React.useActionState(disableMfaAction, initial);
  // Status aktif berubah dari server: formulir QR yang lama tidak boleh tertinggal di layar.
  const [seen, setSeen] = React.useState(enabled);

  if (seen !== enabled) {
    setSeen(enabled);
    setEnrollment(null);
  }

  return (
    <Card className="border-card-edge shadow-sm">
      <CardHeader className="border-b bg-card-header">
        <CardTitle className="flex items-center gap-2 text-base">
          <Smartphone className="size-4 text-blue-600" />
          Verifikasi 2 Langkah
          <Badge variant="outline" className={enabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-600"}>{enabled ? "Aktif" : "Belum aktif"}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-5">
        <p className="text-sm text-slate-600">Selain kata sandi, masuk akan meminta kode dari aplikasi authenticator (Google Authenticator, Microsoft Authenticator, dan sejenisnya). Gratis, tanpa SMS.</p>

        {enabled ? (
          <form action={off} className="space-y-3">
            <Message state={offState.error ? offState : confirmState} />
            <CodeField id="mfa-off" />
            <button type="submit" disabled={turningOff} className={`${secondaryButton} btn-danger`}>
              {turningOff && <Loader2 className="size-4 animate-spin" />}
              Matikan verifikasi 2 langkah
            </button>
          </form>
        ) : (
          <>
            <Message state={offState} />
            {enrollment?.ok ? (
              <form action={confirm} className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
                  <li>Buka aplikasi authenticator di ponsel, pilih tambah akun.</li>
                  <li>Pindai kode QR ini.</li>
                  <li>Masukkan 6 angka yang muncul.</li>
                </ol>
                {/* eslint-disable-next-line @next/next/no-img-element -- QR berupa data URI dari layanan masuk, bukan berkas. */}
                <img src={enrollment.qr} alt="Kode QR untuk aplikasi authenticator" className="size-44 rounded-lg border border-slate-200 bg-white p-2" />
                <p className="text-xs text-muted-foreground">Tidak bisa memindai? Ketik kunci ini: <code className="break-all font-mono text-slate-700">{enrollment.secret}</code></p>
                <input type="hidden" name="factorId" value={enrollment.factorId} />
                <CodeField id="mfa-on" />
                <Message state={{ error: confirmState.error }} />
                <button type="submit" disabled={confirming} className={`${primaryButton} btn-primary`}>
                  {confirming && <Loader2 className="size-4 animate-spin" />}
                  Aktifkan
                </button>
              </form>
            ) : (
              <>
                {enrollment && !enrollment.ok && <Message state={{ error: enrollment.error }} />}
                <button type="button" disabled={starting} onClick={() => start(async () => setEnrollment(await startEnrollmentAction()))} className={`${primaryButton} btn-primary`}>
                  {starting && <Loader2 className="size-4 animate-spin" />}
                  Siapkan verifikasi 2 langkah
                </button>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

const ICONS = { mobile: Smartphone, tablet: Tablet } as const;

export function DevicesCard({ devices }: { devices: DeviceRow[] }) {
  const [state, setState] = React.useState<FormState>({});
  const [pending, start] = React.useTransition();

  return (
    <Card className="border-card-edge shadow-sm">
      <CardHeader className="border-b bg-card-header">
        <CardTitle className="flex items-center gap-2 text-base">
          <Laptop className="size-4 text-blue-600" />
          Perangkat yang Sedang Masuk
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-5">
        <p className="text-sm text-slate-600">Lokasi adalah perkiraan dari alamat internet, jadi bisa menunjuk kota penyedia layanan. Perangkat yang masuk sebelum daftar ini ada baru muncul saat membuka halaman ini.</p>
        <Message state={state} />
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {devices.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">Belum ada catatan perangkat.</li>}
          {devices.map((d) => {
            const Icon = ICONS[d.device as keyof typeof ICONS] ?? Laptop;

            return (
              <li key={d.sessionId} className="flex flex-wrap items-center gap-3 px-3 py-3">
                <Icon className="size-5 shrink-0 text-slate-500" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium break-words text-slate-800">{d.label}</p>
                  <p className="text-xs text-muted-foreground">Masuk {d.signedInAt}</p>
                </div>
                {d.current ? (
                  <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">Perangkat ini</Badge>
                ) : (
                  <button type="button" disabled={pending} onClick={() => start(async () => setState(await endDeviceAction(d.sessionId)))} className={`${secondaryButton} btn-danger`}>Keluarkan</button>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
