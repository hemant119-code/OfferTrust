"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type Account, api, json } from "../lib/api";

export function useAccount() {
  return useQuery({queryKey:["account"], queryFn:()=>api<Account>("/auth/me")});
}

export function useAction() {
  const account = useAccount();
  return async <T,>(path: string, body: unknown) => api<T>(path, json(body, account.data?.csrf));
}

export function SignIn({mfa = false}: {mfa?: boolean}) {
  return <div className="panel pad stack"><p>{mfa ? "Enable two-factor authentication on your account to access this workspace." : "Sign in to continue."}</p>
    <div><Link className="button" href="/account">{mfa ? "Open account settings" : "Sign in"}</Link></div></div>;
}

export function Status({message, error}: {message?: string; error?: string}) {
  return <>{message && <p className="success" role="status">{message}</p>}{error && <p className="error" role="alert">{error}</p>}</>;
}

export function Field({name, label, type = "text", required = true, defaultValue, min, max}:
  {name:string; label:string; type?:string; required?:boolean; defaultValue?:string|number; min?:number; max?:number}) {
  return <label className="field">{label}<input name={name} type={type} required={required} defaultValue={defaultValue} min={min} max={max}/></label>;
}
