"use client";

import {useQuery} from "@tanstack/react-query";
import {use} from "react";
import {Channels, type Company, NextSteps, Verdict} from "../../../components/verification";
import {api} from "../../../lib/api";

export default function VerifyPage({params}: {params:Promise<{id:string}>}) {
  const {id} = use(params);
  const result = useQuery({queryKey:["verify",id], queryFn:()=>api<{verdict:string;status:string;company:Company;log_index:number;revoked_on?:string}>("/v1/verify/" + encodeURIComponent(id))});
  return <section className="wrap section"><h1>OfferSeal verification</h1>
    {result.isPending && <p role="status">Checking issuer signature…</p>}
    {result.error && <p className="error" role="alert">{result.error.message}</p>}
    {result.data && <>
      <div className="panel pad stack">
        <div><Verdict status={result.data.verdict}/></div>
        <p>Offer status · {result.data.status.replaceAll("_"," ")}</p>
        {result.data.revoked_on && <p>Revoked on {result.data.revoked_on}</p>}
        <a className="text-link" href={"/api/v1/log/inclusion/" + result.data.log_index}>Included in log at index {result.data.log_index}</a>
        <p className="muted small">Upload your PDF to check that its bytes match the signed version.</p>
      </div>
      <div className="panel pad"><Channels company={result.data.company}/></div>
      <NextSteps/>
    </>}
  </section>;
}
