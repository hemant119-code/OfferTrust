"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { type Account, api, json } from "../../lib/api";

const schema = z.object({email: z.email(), password: z.string().min(12), code: z.string()});

export default function AccountPage() {
  const cache = useQueryClient();
  const user = useQuery({queryKey:["account"], queryFn:()=>api<Account>("/auth/me")});
  const form = useForm({resolver:zodResolver(schema), defaultValues:{email:"",password:"",code:""}});
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [verify, setVerify] = useState(() => typeof window === "undefined" ? "" : new URLSearchParams(window.location.hash.slice(1)).get("verify") ?? "");
  const change = useMutation({mutationFn: async ({path, body}: {path:string; body:unknown}) => api<Record<string,unknown>>(path,json(body,user.data?.csrf)),
    onMutate:()=>{setError("");setMessage("");},
    onError: err=>setError(err.message),
    onSuccess: async (data, variables)=>{
      if (variables.path.endsWith("/setup")) setSecret(String(data.secret));
      if (variables.path.endsWith("/signup")) {
        setMessage("Check your email for the confirmation link.");
        if (data.demo_token) setVerify(String(data.demo_token));
      }
      if (variables.path === "/auth/confirm") {setVerify("");setCreating(false);setMessage("Email confirmed. Sign in below.");}
      if (variables.path === "/auth/totp/confirm") {setSecret("");setCode("");}
      await cache.invalidateQueries({queryKey:["account"]});
    }});
  return <section className="wrap section">
    <h1>{user.data ? "Your account" : creating ? "Create an account" : "Sign in"}</h1>
    <p className="lede">Manage your vault, company access and two-factor authentication.</p>
    {verify && <div suppressHydrationWarning className="panel pad"><button className="button" onClick={()=>change.mutate({path:"/auth/confirm",body:{token:verify}})}>Confirm email</button></div>}
    {user.isPending ? <p role="status">Loading account…</p> : user.data ? <div className="panel pad stack">
      <p className="break">{user.data.email}</p>
      <div className="toolbar">
        <Link href="/vault" className="button">Offer vault</Link>
        <Link href="/company" className="button secondary">Company workspace</Link>
        {user.data.role === "moderator" && <Link href="/moderation" className="button secondary">Moderation</Link>}
        {user.data.role === "admin" && <Link href="/admin" className="button secondary">Platform admin</Link>}
        <button className="button secondary" onClick={()=>change.mutate({path:"/auth/logout",body:{}})}>Sign out</button>
      </div>
      <div className="divider stack">
        <h2>Two-factor authentication</h2>
        {user.data.mfa ? <p className="success">Enabled for this session.</p> : secret ? <>
          <p className="muted">Add this setup key to your authenticator, then enter its current code.</p>
          <code className="break">{secret}</code>
          <form className="stack" onSubmit={event=>{event.preventDefault();change.mutate({path:"/auth/totp/confirm",body:{code}});}}>
            <label className="field">Authenticator code<input inputMode="numeric" pattern="[0-9]{6}" required value={code} onChange={event=>setCode(event.target.value)}/></label>
            <button className="button" disabled={change.isPending}>Enable two-factor authentication</button>
          </form>
        </> : <div><button className="button secondary" disabled={change.isPending} onClick={()=>change.mutate({path:"/auth/totp/setup",body:{}})}>Set up two-factor authentication</button></div>}
      </div>
    </div> : <form className="panel pad stack" onSubmit={form.handleSubmit(data=>change.mutate({path:creating ? "/auth/signup" : "/auth/login",
      body:{email:data.email,password:data.password,...(!creating && data.code ? {code:data.code} : {})}}))}>
      <label className="field">Email<input type="email" autoComplete="email" {...form.register("email")}/></label>
      <label className="field">Password<input type="password" autoComplete={creating ? "new-password" : "current-password"} {...form.register("password")}/></label>
      {!creating && <label className="field">Authenticator code, if enabled<input inputMode="numeric" autoComplete="one-time-code" {...form.register("code")}/></label>}
      {(form.formState.errors.email || form.formState.errors.password) && <p className="error" role="alert">Enter a valid email and a password of at least 12 characters.</p>}
      <div className="toolbar">
        <button className="button" disabled={change.isPending}>{creating ? "Create account" : "Sign in"}</button>
        <button type="button" className="button secondary" onClick={()=>setCreating(!creating)}>{creating ? "Back to sign in" : "Create an account"}</button>
      </div>
    </form>}
    {(error || message) && <div className="stack">{error && <p className="error" role="alert">{error}</p>}{message && <p className="success" role="status">{message}</p>}</div>}
  </section>;
}
