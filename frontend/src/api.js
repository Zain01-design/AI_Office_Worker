const BASE = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://localhost:8001" : "");
export function token(){ return localStorage.getItem("aow_token"); }
export async function api(path, options={}) {
  const headers = { "Content-Type":"application/json", ...(options.headers||{}) };
  if(token()) headers.Authorization = `Bearer ${token()}`;
  const response = await fetch(`${BASE}${path}`, {...options, headers});
  const data = response.status === 204 ? null : await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.detail || "Something went wrong.");
  return data;
}
