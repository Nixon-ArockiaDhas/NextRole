'use client';
import * as React from 'react';
import {Select,SelectContent,SelectGroup,SelectItem,SelectLabel,SelectTrigger,SelectValue} from './select';

type Props=Omit<React.ComponentProps<'select'>,'size'|'multiple'> & {size?:'sm'|'default'};
const EMPTY='__nextrole_empty_choice__';
function optionValue(props:Record<string,unknown>){return String(props.value??props.children??'')}
function firstOption(children:React.ReactNode):string|undefined {
 for(const child of React.Children.toArray(children)){if(!React.isValidElement<Record<string,unknown>>(child))continue;if(child.type==='option')return optionValue(child.props);const found=firstOption(child.props.children as React.ReactNode);if(found!==undefined)return found;}
}
function items(children:React.ReactNode):React.ReactNode {
 return React.Children.map(children,child=>{
  if(!React.isValidElement<Record<string,unknown>>(child))return null;
  if(child.type==='option'){const value=optionValue(child.props);return <SelectItem key={value} value={value||EMPTY} disabled={Boolean(child.props.disabled)}>{child.props.children as React.ReactNode}</SelectItem>}
  if(child.type==='optgroup')return <SelectGroup><SelectLabel>{String(child.props.label||'')}</SelectLabel>{items(child.props.children as React.ReactNode)}</SelectGroup>;
  return items(child.props.children as React.ReactNode);
 });
}
/** Keeps existing forms and change events while using shadcn's portalled Radix menu. */
export function NativeSelect({children,className,value,defaultValue,onChange,name,id,disabled,required,size='default',...props}:Props){
 const native=React.useRef<HTMLSelectElement>(null),trigger=React.useRef<HTMLButtonElement>(null);
 const initial=String(defaultValue??firstOption(children)??'');
 const [current,setCurrent]=React.useState(initial),[label,setLabel]=React.useState<string>();
 const selected=String(value??current);
 React.useEffect(()=>{const parent=trigger.current?.closest('label');const text=parent?Array.from(parent.childNodes).filter(node=>node.nodeType===3).map(node=>node.textContent).join(' ').trim():'';if(text)setLabel(text)},[]);
 React.useEffect(()=>{const form=native.current?.form;if(!form)return;const reset=()=>setCurrent(initial);form.addEventListener('reset',reset);return()=>form.removeEventListener('reset',reset)},[initial]);
 return <><Select value={selected||EMPTY} disabled={disabled} onValueChange={next=>{const raw=next===EMPTY?'':next;setCurrent(raw);if(native.current){native.current.value=raw;native.current.dispatchEvent(new Event('change',{bubbles:true}));}}}>
 <SelectTrigger ref={trigger} id={id} autoFocus={props.autoFocus} className={'app-select '+(className||'')} size={size} aria-label={props['aria-label']||label} aria-describedby={props['aria-describedby']} aria-required={required} aria-invalid={props['aria-invalid']}><SelectValue/></SelectTrigger>
 <SelectContent position="popper" sideOffset={6} collisionPadding={12} className="app-select-menu">{items(children)}</SelectContent>
 </Select><select ref={native} form={props.form} onInvalid={event=>{event.preventDefault();trigger.current?.focus()}} name={name} value={selected} disabled={disabled} required={required} onChange={onChange} aria-hidden="true" tabIndex={-1} className="select-form-control">{children}</select></>;
}
export function NativeSelectOption(props:React.ComponentProps<'option'>){return <option {...props}/>}
export function NativeSelectOptGroup(props:React.ComponentProps<'optgroup'>){return <optgroup {...props}/>}
