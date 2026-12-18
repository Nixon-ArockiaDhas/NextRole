export const countries=[['IN','India','INR'],['US','United States','USD'],['GB','United Kingdom','GBP'],['CA','Canada','CAD'],['AU','Australia','AUD'],['DE','Germany','EUR'],['SG','Singapore','SGD'],['AE','United Arab Emirates','AED'],['ANY','Worldwide','USD']] as const;
export type SearchScope={country?:string;location?:string;query?:string};
export function searchScope(input:SearchScope={}):Required<SearchScope>{
 const location=(input.location||'').trim().slice(0,120);
 const inferred=/\b(india|chennai|mumbai|bengaluru|bangalore|delhi|hyderabad|pune)\b/i.test(location)?'IN':/\b(usa|united states|new york|san francisco|seattle)\b/i.test(location)?'US':/\b(uk|united kingdom|london)\b/i.test(location)?'GB':/\b(canada|toronto|vancouver)\b/i.test(location)?'CA':/\b(australia|sydney|melbourne)\b/i.test(location)?'AU':/\b(germany|berlin|munich)\b/i.test(location)?'DE':/singapore/i.test(location)?'SG':/\b(dubai|uae|united arab emirates)\b/i.test(location)?'AE':'ANY';
 const country=countries.some(c=>c[0]===input.country)&&input.country!=='ANY'?input.country!:inferred;
 return {country,location,query:(input.query||'').trim().slice(0,120)};
}
export function regionLocation(scope:SearchScope){const s=searchScope(scope);return [s.location,countries.find(c=>c[0]===s.country&&c[0]!=='ANY')?.[1]].filter(Boolean).join(', ')}
