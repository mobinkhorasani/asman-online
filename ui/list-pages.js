'use strict';
// Each marker owns one list. Only create records as their next batch is needed.
window.AsmanList=(()=>{
 const size=25, pending=new Map(), limits=new Map();
 let sequence=0;
 function identity(row){return row&&typeof row==='object'?(row.id??row.code??row.key??row.tracking_no??''):row;}
 function state(rows,name){
  const key=name?JSON.stringify([name,rows.length,identity(rows[0]),identity(rows.at(-1))]):'';
  return {key,offset:Math.min(rows.length,limits.get(key)||size)};
 }
 function remember(page){
  if(!page.key)return;
  limits.delete(page.key);limits.set(page.key,page.offset);
  if(limits.size>100)limits.delete(limits.keys().next().value);
 }
 function marker(page,container){
  const id=String(++sequence);
  pending.set(id,page);queueMicrotask(()=>pending.delete(id));
  const tag='<asman-list-more data-page="'+id+'"><button type="button" class="list-more">نمایش موارد بیشتر</button></asman-list-more>';
  if(container==='tr')return '<tr data-list-tail><td colspan="100">'+tag+'</td></tr>';
  if(container==='li')return '<li data-list-tail>'+tag+'</li>';
  return tag;
 }
 function html(rows,render,container='div',name=''){
  const page=state(rows,name);
  const batch=(start,end)=>rows.slice(start,end).map((row,i)=>render(row,start+i)).join('');
  const first=batch(0,page.offset);
  page.total=rows.length;
  page.append=(tail,start,end)=>tail.insertAdjacentHTML('beforebegin',batch(start,end));
  return page.offset<rows.length?first+marker(page,container):first;
 }
 function nodes(parent,rows,render,name=''){
  const page=state(rows,name);
  function batch(start,end){
   const fragment=document.createDocumentFragment();
   for(let i=start;i<end;i++)fragment.append(render(rows[i],i));
   return fragment;
  }
  parent.replaceChildren(batch(0,page.offset));page.total=rows.length;
  page.append=(tail,start,end)=>tail.before(batch(start,end));
  if(page.offset<rows.length)parent.insertAdjacentHTML('beforeend',marker(page,'div'));
 }
 class ListMore extends HTMLElement{
  connectedCallback(){
   this.page??=pending.get(this.dataset.page);
   if(!this.page)return;
   this.button=this.querySelector('button');
   if(!this.button)return;
   this.button.onclick=()=>this.next();
   if(window.IntersectionObserver){
    this.observer=new IntersectionObserver(entries=>{
     if(this.isConnected&&entries.some(e=>e.isIntersecting))this.next();
    },{rootMargin:'100px 0px'});
    this.observer.observe(this);
   }
  }
  disconnectedCallback(){this.observer?.disconnect();}
  next(all=false){
   const p=this.page;
   if(!p||!this.isConnected||p.offset>=p.total)return;
   const tail=this.closest('[data-list-tail]')||this, parent=tail.parentElement;
   this.observer?.disconnect();
   const end=all?p.total:Math.min(p.total,p.offset+size);
   p.append(tail,p.offset,end);p.offset=end;if(!all)remember(p);
   if(end===p.total)tail.remove();else this.observer?.observe(this);
   parent.dispatchEvent(new CustomEvent('asman-list-appended',{bubbles:true}));
  }
 }
 customElements.define('asman-list-more',ListMore);
 function complete(root=document){
  for(let markers=root.querySelectorAll('asman-list-more');markers.length;markers=root.querySelectorAll('asman-list-more')){
   const ready=[...markers].filter(marker=>marker.page&&marker.page.offset<marker.page.total);
   if(!ready.length)break;
   ready.forEach(marker=>marker.next(true));
  }
 }
 function fullCopy(root){
  const copy=root.cloneNode(true);
  const pages=new Map([...root.querySelectorAll('asman-list-more')].map(marker=>[marker.dataset.page,marker.page]));
  for(let marker=copy.querySelector('asman-list-more');marker;marker=copy.querySelector('asman-list-more')){
   const tail=marker.closest('[data-list-tail]')||marker,page=pages.get(marker.dataset.page)||pending.get(marker.dataset.page);
   if(page)page.append(tail,page.offset,page.total);
   tail.remove();
  }
  return copy;
 }
 window.addEventListener('beforeprint',()=>complete());
 if (!document.currentScript?.hasAttribute('data-external-styles')) {
  const style=document.createElement('style');style.textContent='asman-list-more{display:block;grid-column:1/-1;text-align:center;padding:8px}asman-list-more button{cursor:pointer;color:#28538b;background:#f5f8fc;border:1px solid #c8d8ea;border-radius:8px;padding:7px 14px;font:inherit}';document.head.append(style);
 }
 return {html,nodes,complete,fullCopy};
})();


// Keep CSS column widths and DOM order while stacking each column independently.
if (typeof customElements !== 'undefined' && !customElements.get('asman-card-grid')) {
  customElements.define('asman-card-grid', class extends HTMLElement {
    connectedCallback() {
      this.resize = new ResizeObserver(() => this.schedule());
      this.childrenChanged = new MutationObserver(() => this.observeCards());
      this.childrenChanged.observe(this, { childList: true });
      this.observeCards();
    }

    disconnectedCallback() {
      this.resize.disconnect();
      this.childrenChanged.disconnect();
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }

    observeCards() {
      this.resize.disconnect();
      this.resize.observe(this);
      for (const card of this.children) this.resize.observe(card, { box: 'border-box' });
      this.schedule();
    }

    schedule() {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.pack();
      });
    }

    pack() {
      const cards = Array.from(this.children).filter(card => card.offsetWidth);
      const placed = [];
      const gap = parseFloat(getComputedStyle(this).columnGap) || 0;
      for (const card of cards) {
        const left = card.offsetLeft, right = left + card.offsetWidth;
        // A wide chart must clear every earlier card that shares its horizontal space.
        let top = 0;
        for (const prior of placed) {
          if (left < prior.right && right > prior.left) top = Math.max(top, prior.bottom + gap);
        }
        placed.push({ left, right, top, bottom: top + card.offsetHeight });
      }
      const pack = placed.some(box => box.top > 0) && placed.some(box => box.left !== placed[0].left);
      if (pack) {
        cards.forEach((card, index) => card.style.setProperty('--card-top', placed[index].top + 'px'));
        this.style.setProperty('--stack-height', Math.max(...placed.map(box => box.bottom)) + 'px');
      }
      this.toggleAttribute('data-packed', pack);
    }
  });
}
