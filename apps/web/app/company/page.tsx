"use client";

import {useQuery} from "@tanstack/react-query";
import Link from "next/link";
import {useState} from "react";
import {Field, SignIn, Status, useAccount, useAction} from "../../components/workspace";
import {api} from "../../lib/api";

type Company = {id:string; name:string; tier:string; role:string};
type Offer = {id:string; role:string; status:string};

export default function CompanyPage() {
  const account = useAccount();
  const action = useAction();
  const companies = useQuery({queryKey:["my-companies",account.data?.email],enabled:!!account.data?.mfa,
    queryFn:()=>api<Company[]>("/v1/companies/mine")});
  const [selected,setSelected] = useState("");
  const [domain,setDomain] = useState<{domain:string;record:string}>();
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [filter,setFilter] = useState("");
  const [issued,setIssued] = useState<{id:string;url:string;claim_url:string}>();
  const [invite,setInvite] = useState("");
  const [review,setReview] = useState<Record<string, string | number>>();
  const company = companies.data?.find(row=>row.id===selected) ?? companies.data?.[0];
  const base = "/v1/companies/" + company?.id;
  const offers = useQuery({queryKey:["company-offers",company?.id],enabled:!!company,
    queryFn:()=>api<Offer[]>(base + "/offers")});
  const members = useQuery({queryKey:["company-members",company?.id],enabled:company?.role==="admin",
    queryFn:()=>api<{id:string;name:string;role:string;active:boolean}[]>(base+"/members")});
  const keys = useQuery({queryKey:["company-keys",company?.id],enabled:company?.role==="admin",
    queryFn:()=>apiViaWellKnown(company!.id)});
  async function run<T>(task:()=>Promise<T>, done:(data:T)=>void) {
    setBusy(true);setMessage("");setError("");
    try {done(await task());} catch (err) {setError((err as Error).message);}
    finally {setBusy(false);}
  }
  const values = (event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    return Object.fromEntries(new FormData(event.currentTarget)) as Record<string,string>;
  };
  return <section className="wrap section">
    <h1>Company workspace</h1>
    <p className="lede">Verify official channels, invite recruiters and issue offers with OfferSeal.</p>
    {account.isPending ? <p role="status">Loading account…</p> : !account.data?.mfa ? <SignIn mfa={!!account.data}/> : <>
      <Status message={message} error={error || companies.error?.message}/>
      <details className="panel pad"><summary>Create a company</summary>
        <form className="stack" onSubmit={event=>{const data=values(event);void run(()=>action<Company>("/v1/companies",{...data,careers:data.careers || null}),
          row=>{setSelected(row.id);setDomain(undefined);void companies.refetch();setMessage("Company created.");});}}>
          <div className="fields"><Field name="legal_name" label="Legal name"/><Field name="brand_name" label="Brand name"/>
            <Field name="website" label="Official website" type="url"/><Field name="careers" label="Careers URL" type="url" required={false}/>
            <Field name="country" label="Country code" defaultValue="IN"/><Field name="registry_id" label="Registration ID"/></div>
          <button className="button" disabled={busy}>Create company</button>
        </form>
      </details>
      <details className="panel pad"><summary>Accept a recruiter invitation</summary>
        <form className="stack" onSubmit={event=>{const data=values(event);const fromLink = new URLSearchParams(location.hash.slice(1)).get("invite");
          void run(()=>action<{company_id:string}>("/v1/companies/invites/accept",{token:data.token || fromLink}),
            row=>{setSelected(row.company_id);void companies.refetch();setMessage("Invitation accepted.");});}}>
          <Field name="token" label="Invitation token, or use the token in this link" required={false}/>
          <button className="button" disabled={busy}>Accept invitation</button>
        </form>
      </details>
      {company && <div className="stack">
        <label className="field">Company<select value={company.id} onChange={event=>{setSelected(event.target.value);setDomain(undefined);setInvite("");setReview(undefined);setIssued(undefined);}}>
          {companies.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <div className="toolbar"><span className="tag">{company.tier}</span>{company.tier!=="Unverified" && <Link className="text-link" href={"/registry/" + company.id}>View public registry page</Link>}</div>
        {company.role==="admin" && <>
          <details className="panel pad" open={company.tier==="Unverified"}>
            <summary>Verify a domain</summary>
            <form className="stack" onSubmit={event=>{const data=values(event);
              void run(()=>action<{domain:string;record:string}>(base+"/domains",data),setDomain);}}>
              <Field name="domain" label="Company email domain"/><button className="button" disabled={busy}>Get DNS challenge</button>
            </form>
            {domain && <div className="stack divider"><p>Add this TXT record at <strong>{domain.domain}</strong>.</p><code className="break">{domain.record}</code>
              <button className="button secondary" disabled={busy} onClick={()=>run(()=>action(base+"/domains/"+encodeURIComponent(domain.domain)+"/verify",{}),
                ()=>{void companies.refetch();setMessage("Domain verified.");})}>Verify TXT record</button></div>}
          </details>
          <details className="panel pad"><summary>Invite or revoke recruiters</summary>
            <form className="stack" onSubmit={event=>{const data=values(event);void run(()=>action<{demo_token?:string}>(base+"/invites",data),
              row=>{setMessage("Recruiter invitation sent.");setInvite(row.demo_token ?? "");});}}>
              <div className="fields"><Field name="name" label="Recruiter name"/><Field name="title" label="Recruiter title"/>
                <Field name="email" label="Recruiter email" type="email"/></div>
              <button className="button" disabled={busy}>Invite recruiter</button>
              {invite && <p className="break muted small">Demo invitation token <code>{invite}</code></p>}
            </form>
            {members.data?.filter(row=>row.role==="recruiter").map(row=><div className="divider toolbar" key={row.id}><span>{row.name} · {row.active ? "Active" : "Revoked"}</span>
              {row.active && <button className="button secondary" disabled={busy} onClick={()=>{const confirmation=window.prompt("Type REVOKE RECRUITER to confirm.");
                if (confirmation) void run(()=>action(base+"/members/"+row.id+"/revoke",{action:"revoke",confirmation}),()=>{void members.refetch();setMessage("Recruiter revoked.");});}}>Revoke recruiter</button>}</div>)}
          </details>
          {company.tier!=="Unverified" && <details className="panel pad"><summary>Signing keys</summary>
            <div className="stack">
              <button className="button secondary" disabled={busy} onClick={()=>{const confirmation=window.prompt("Type ROTATE KEY to confirm.");
                if (confirmation) void run(()=>action(base+"/keys",{action:"rotate",confirmation}),()=>{void keys.refetch();setMessage("Signing key rotated.");});}}>Rotate key</button>
              {keys.data?.keys.map(key=><div className="toolbar break" key={key.kid}><code>{key.kid}</code><span>{key.status}</span>
                {key.status!=="revoked" && <button className="button secondary" disabled={busy} onClick={()=>{const confirmation=window.prompt("Type REVOKE KEY to confirm.");
                  if (confirmation) void run(()=>action(base+"/keys",{action:"revoke",key_id:key.kid,confirmation}),()=>{void keys.refetch();setMessage("Signing key revoked.");});}}>Revoke key</button>}</div>)}
            </div></details>}
        </>}
        {company.tier!=="Unverified" && <div className="panel pad stack"><h2>Issue a sealed offer</h2>
          {review ? <div className="stack">
            <h3>Review offer details</h3><p className="break">{review.candidate_name} · {review.candidate_email}</p>
            <p>{review.role} · {review.location} · starts {review.start_date}</p>
            <p>{review.currency} {(Number(review.base)+Number(review.variable)+Number(review.joining_bonus)).toLocaleString()} total cash CTC</p>
            <div className="toolbar"><button className="button secondary" onClick={()=>setReview(undefined)}>Edit details</button>
              <button className="button" disabled={busy} onClick={()=>run(()=>action<{id:string;url:string;claim_url:string}>("/v1/offers",review),
                row=>{setIssued(row);setReview(undefined);void offers.refetch();void keys.refetch();setMessage("Sealed offer issued.");})}>Issue offer</button></div>
          </div> : <form className="stack" onSubmit={event=>{const data=values(event);
            const numeric=["base","variable","joining_bonus","equity_units","cliff_months","notice_days"];
            setReview({company_id:company.id,...data,...Object.fromEntries(numeric.map(key=>[key,Number(data[key] || 0)]))});}}>
            <div className="fields">
              <Field name="candidate_name" label="Candidate name"/><Field name="candidate_email" label="Candidate email" type="email"/>
              <Field name="role" label="Role title"/><Field name="location" label="Location"/>
              <Field name="level" label="Level" required={false}/><Field name="department" label="Department" required={false}/>
              <Field name="start_date" label="Start date" type="date"/><Field name="expires_on" label="Expires on" type="date"/>
              <label className="field">Work mode<select name="work_mode" defaultValue="Hybrid"><option>On-site</option><option>Hybrid</option><option>Remote</option></select></label>
              <label className="field">Employment type<select name="employment_type"><option>Full-time</option><option>Part-time</option><option>Contract</option><option>Internship</option></select></label>
              <label className="field">Currency<select name="currency"><option>INR</option><option>USD</option><option>GBP</option><option>EUR</option></select></label>
              <Field name="base" label="Base salary" type="number" min={1}/><Field name="variable" label="Variable pay" type="number" min={0} required={false}/>
              <Field name="joining_bonus" label="Joining bonus" type="number" min={0} required={false}/>
              <Field name="equity_units" label="Equity units" type="number" min={0} required={false}/><Field name="vesting" label="Vesting" required={false}/>
              <Field name="cliff_months" label="Cliff months" type="number" min={0} max={120} required={false}/>
              <Field name="notice_days" label="Notice days" type="number" min={0} max={365} required={false}/>
            </div>
            <label className="field">Benefits<textarea name="benefits" maxLength={360}/></label>
            <button className="button" disabled={busy}>Review offer</button>
          </form>}
          {issued && <div className="toolbar divider"><Link className="text-link" href={"/v/"+issued.id}>Verify issued offer</Link>
            <a className="text-link" href={"/api/v1/offers/"+issued.id+"/pdf"}>Download sealed PDF</a>
            <Link className="text-link" href={"/vault#claim="+issued.id}>Candidate claim link</Link></div>}
        </div>}
        <div className="panel pad stack"><h2>Issued offers</h2>
          <label className="field">Filter by status<select value={filter} onChange={event=>setFilter(event.target.value)}><option value="">All statuses</option>
            {[...new Set(offers.data?.map(offer=>offer.status))].map(status=><option key={status}>{status}</option>)}</select></label>
          {!offers.data?.length && <p className="muted">No offers yet.</p>}
          {offers.data?.filter(row=>!filter || row.status===filter).map(row=><div className="toolbar divider" key={row.id}>
            <Link className="text-link" href={"/v/"+row.id}>{row.role}</Link><span className="tag">{row.status}</span>
            <a className="text-link" href={"/api/v1/offers/"+row.id+"/pdf"}>PDF</a>
            {company.role==="admin" && row.status!=="REVOKED" && <button className="button secondary" onClick={()=>{
              const confirmation=window.prompt("Type REVOKE OFFER to confirm.");
              if (confirmation) void run(()=>action("/v1/offers/"+row.id+"/state",{status:"REVOKED",confirmation}),()=>{void offers.refetch();setMessage("Offer revoked.");});
            }}>Revoke offer</button>}</div>)}
        </div>
      </div>}
    </>}
  </section>;
}

async function apiViaWellKnown(id:string): Promise<{keys:{kid:string;status:string}[]}> {
  const result=await fetch("/.well-known/offertrust/companies/"+id+"/keys.json",{cache:"no-store"});
  if (!result.ok) throw new Error("Signing keys could not be loaded.");
  return result.json();
}
