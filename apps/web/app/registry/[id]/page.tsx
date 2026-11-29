"use client";

import {useQuery} from "@tanstack/react-query";
import {use} from "react";
import {Channels, type Company} from "../../../components/verification";
import {api} from "../../../lib/api";

export default function RegistryCompany({params}: {params:Promise<{id:string}>}) {
  const {id} = use(params);
  const company = useQuery({queryKey:["company",id],queryFn:()=>api<Company>("/v1/companies/" + encodeURIComponent(id))});
  return <section className="wrap section"><h1>{company.data?.name ?? "Company registry"}</h1>
    {company.isPending && <p role="status">Loading company…</p>}
    {company.error && <p className="error" role="alert">{company.error.message}</p>}
    {company.data && <div className="panel pad stack"><Channels company={company.data}/><p>{company.data.offers} sealed offers issued</p></div>}
  </section>;
}
