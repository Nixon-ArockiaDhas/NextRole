"use client";
import {DropdownMenuItem} from "./ui/dropdown-menu";
import { Input } from "@/components/ui/input";

import { Button } from "@/components/ui/button";


export function DeleteResume({ id, name, menuItem=false }: { id: string; name: string; menuItem?:boolean }) {
  return <form action="/api/workspace/delete-resume" method="post" onSubmit={event => {
    if (!window.confirm(`Delete "${name}" and its extraction review records? This permanently removes the stored file. Your profile remains available.`)) event.preventDefault();
  }}>
    <Input type="hidden" name="resumeId" value={id} />
    <>{menuItem?<DropdownMenuItem asChild onSelect={event=>event.preventDefault()}><Button variant="ghost" type="submit">Delete resume</Button></DropdownMenuItem>:<Button className="button secondary compact" type="submit">Delete resume</Button>}</>
  </form>;
}
