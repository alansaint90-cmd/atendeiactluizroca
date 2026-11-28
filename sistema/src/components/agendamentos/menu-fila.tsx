"use client";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
export function MenuFila({rotulo,children,compacto=false,className}:{rotulo:string;children:ReactNode;compacto?:boolean;className?:string}){
 const botao=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
 const [pos,setPos]=useState<{left:number;top?:number;bottom?:number;width:number}|null>(null);
 useEffect(()=>{if(!pos)return;const fechar=(e:PointerEvent)=>{if(!menu.current?.contains(e.target as Node)&&!botao.current?.contains(e.target as Node))setPos(null);};const sair=()=>setPos(null);const tecla=(e:KeyboardEvent)=>{if(e.key==='Escape'){setPos(null);botao.current?.focus();}};document.addEventListener('pointerdown',fechar);document.addEventListener('keydown',tecla);window.addEventListener('resize',sair);window.addEventListener('scroll',sair,true);menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();return()=>{document.removeEventListener('pointerdown',fechar);document.removeEventListener('keydown',tecla);window.removeEventListener('resize',sair);window.removeEventListener('scroll',sair,true);};},[pos]);
 function alternarMenu() {
  if (pos) { setPos(null); return; }
  if (!botao.current) return;
  const limite = botao.current.getBoundingClientRect();
  const width = Math.min(compacto ? 180 : 280, innerWidth - 24);
  const left = Math.max(12, Math.min(innerWidth - width - 12, limite.right - width));
  const espacoAbaixo = innerHeight - limite.bottom;
  const abrirAcima = espacoAbaixo < (compacto ? 76 : 260) && limite.top > espacoAbaixo;
  setPos(abrirAcima ? { width, left, bottom: innerHeight - limite.top + 6 } : { width, left, top: limite.bottom + 6 });
 }
 return <><button ref={botao} className={className ?? "secondary fila-trigger"} type="button" aria-label={rotulo} aria-haspopup="menu" aria-expanded={!!pos} onClick={alternarMenu}>⋯</button>{pos&&createPortal(<div ref={menu} className="fila-portal" style={pos} role="menu" aria-label={rotulo} onClick={e=>{if((e.target as HTMLElement).closest('button'))setPos(null);}} onKeyDown={e=>{if(e.key==='Escape'){setPos(null);botao.current?.focus();}if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const op=[...menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],i=op.indexOf(document.activeElement as HTMLButtonElement);op[(i+(e.key==='ArrowDown'?1:-1)+op.length)%op.length]?.focus();}}}>{children}</div>,document.body)}</>;
}
