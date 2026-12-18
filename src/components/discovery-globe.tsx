'use client';
import dynamic from 'next/dynamic';
const Globe=dynamic(()=>import('./ui/globe').then(module=>module.Globe),{ssr:false,loading:()=> <div className="globe-placeholder"/>});
export function DiscoveryGlobe(){return <Globe className="discovery-globe"/>}
