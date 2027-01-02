/* Compare numerical experiments. Only typed, bounded arrays cross the demo sandbox. */
(function () {
  'use strict';
  const levels = ['基础响应', '带上负载', '反馈延迟', '测量噪声', '理想模型'];
  const configs = {
    slide: {
      title:'MuJoCo 滑块动力学', anchor:'把时间停在回弹之前',
      params:[[1,6,.5],[0,10,.5]],
      columns:['时间 (s)','位移 (m)','速度 (m/s)','加速度 (m/s²)','弹簧力 (N)','阻尼力 (N)'],
      metrics:['最大位移 (m)','峰值速率 (m/s)','最终位移 (m)'],
      describe:([u,d]) => '推力 '+u+' N · 阻尼 '+d+' N·s/m',
      note:'MuJoCo 单自由度滑块，质量 2 kg、刚度 8 N/m。初始静止，RK4 步长 5 ms，记录间隔 10 ms，持续 5 s。'
    },
    control: {
      title:'控制环响应', anchor:'把控制环调稳',
      params:[[0,4,1],[4,40,1],[1,18,.1]],
      columns:['时间 (s)','真实位置 (m)','测量值 (m)'],
      metrics:['最大超调 (%)','位置误差 (cm)','结束时间 (s)'],
      describe:([level,k,d]) => levels[level] + ' · K ' + k + ' · D ' + d,
      note:'目标 1 m。质量初始为 1 kg，限力 ±18 N，积分步长 5 ms，曲线每 20 ms 采样。理想模型不限力，使用解析解。'
    },
    mpc: {
      title:'MPC 跟踪', anchor:'一个可以自己拖的-mpc-例子',
      params:[[1,25,1],[1,400,1],[1,400,1],[.01,5,.01],[-500,500,10],[-500,500,10],[0,1,1]],
      columns:['步数','状态 x₁','状态 x₂','控制量 u₁','控制量 u₂'],
      metrics:['第 60 步误差 |e₁|','第 60 步误差 |e₂|','首轮代价 J'],
      describe:([n,q,f,r,a,b,inc]) => (inc ? 'ΔU' : 'U') + ' · N ' + n + ' · Q ' + q + ' · F ' + f + ' · R ' + r + ' · 目标 (' + a + ', ' + b + ')',
      note:'60 步无约束滚动仿真。控制输入只施加到第 59 步。使用不同代价函数时，不宜直接比较 J。'
    }
  };
  function parameters(cfg, list, reference) {
    if (!Array.isArray(list) || list.length !== cfg.params.length) return null;
    if (cfg === configs.control && !reference && list[0] === 4) return null;
    const valid = cfg.params.every(([lo,hi,step],i) => {
      const v = list[i];
      if (!Number.isFinite(v) || v < lo || v > hi) return false;
      const at = (v-lo)/step;
      return Math.abs(at-Math.round(at)) < 1e-6;
    });
    return valid ? list.slice() : null;
  }
  function readSample(cfg, sample) {
    if (!sample || typeof sample !== 'object') return null;
    const params = parameters(cfg,sample.params,sample.reference === true);
    const {rows, metrics} = sample;
    const finite = v => Number.isFinite(v) && Math.abs(v) < 1e120;
    if (!params || !Array.isArray(rows) || rows.length < 2 || rows.length > 600 ||
        !Array.isArray(metrics) || metrics.length !== cfg.metrics.length ||
        !cfg.metrics.every((_,i)=>finite(metrics[i]))) return null;
    for (let i=0; i<rows.length; i++) {
      const row=rows[i];
      if (!Array.isArray(row) || row.length !== cfg.columns.length) return null;
      if (!cfg.columns.every((_,j) => finite(row[j]) ||
          (cfg === configs.mpc && row[j] === null && j > 2 && i === rows.length-1))) return null;
      if (i ? row[0] <= rows[i-1][0] : row[0] !== 0) return null;
    }
    return {params,rows,metrics,at:Number.isSafeInteger(sample.at) ? sample.at : Date.now()};
  }
  function incoming(id,cfg,search=location.search) {
    const query = new URLSearchParams(search);
    const z = Number(query.get('zeta'));
    if (id === 'control' && z >= .1 && z <= 1.5) {
      const d = Math.round(z*120)/10;
      return {params:[0,36,d],reference:[4,36,d]};
    }
    if (query.get('exp') !== id) return {};
    function parse(name,ref) {
      const value = query.get(name);
      if (!value || value.length > 110 || !/^-?\d+(?:\.\d+)?(?:,-?\d+(?:\.\d+)?)*$/.test(value)) return null;
      return parameters(cfg,value.split(',').map(Number),ref);
    }
    const params=parse('values',false);
    return params ? {params,reference:parse('compare',true)} : {};
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { configs, incoming, readSample };
    return;
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href=url; link.download=name;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  }
  const pretty = n => Math.abs(n) >= 1e6 ? n.toExponential(2) : Number(n.toFixed(3)).toString();
  function draw(canvas,cfg,channel,active,ref,exporting) {
    const w = exporting ? 940 : canvas.clientWidth, h=exporting ? 350 : 244;
    if (!w) return;
    const scale = exporting ? 2 : Math.min(3,window.devicePixelRatio || 1);
    canvas.width = Math.round(w*scale); canvas.height = Math.round(h*scale);
    const ctx=canvas.getContext('2d');
    ctx.scale(scale,scale);
    const styles=getComputedStyle(document.documentElement);
    const ink = exporting ? '#334155' : styles.getPropertyValue('--text-2').trim();
    const color = exporting ? '#0869bd' : styles.getPropertyValue('--accent').trim();
    const secondary = exporting ? '#c0511c' : styles.getPropertyValue('--text').trim();
    if (exporting) { ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,w,h); }
    const rows = ref ? active.rows.concat(ref.rows) : active.rows;
    const xmax = Math.max(...rows.map(row=>row[0]),1);
    const ys=rows.map(row=>row[channel]).filter(v=>v!==null);
    if (!ys.length) return;
    let lo=Math.min(0,...ys), hi=Math.max(0,...ys);
    if (hi===lo) hi=lo+1;
    const pad=(hi-lo)*.08;
    lo-=pad; hi+=pad;
    const top=exporting ? 78 : 38, bottom=h-31, left=w<350 ? 50 : 68, right=w-12;
    const X=x=>left+x/xmax*(right-left);
    const Y=y=>bottom-(y-lo)/(hi-lo)*(bottom-top);
    ctx.font=(exporting?'14':'12')+'px system-ui,sans-serif';
    ctx.fillStyle=ink;
    if (exporting) {
      ctx.fillText(cfg.title+'   /   '+cfg.columns[channel]+'   ·   '+cfg.columns[0],16,21);
      ctx.fillStyle=color;ctx.fillText('当前　'+cfg.describe(active.params),16,44);
      if (ref) {ctx.fillStyle=secondary;ctx.fillText('基准　'+cfg.describe(ref.params),16,64);}
    } else {
      ctx.fillText(cfg.columns[channel],4,18);
      ctx.textAlign='right';ctx.fillText(cfg.columns[0],right,18);
    }
    ctx.strokeStyle=ink; ctx.fillStyle=ink;
    function grid(x1,y1,x2,y2) {
      ctx.globalAlpha=.2;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.globalAlpha=1;
    }
    for(let i=0;i<=4;i++) {
      const y=top+(bottom-top)*i/4;
      grid(left,y,right,y);
      ctx.textAlign='right';ctx.fillText(pretty(hi-(hi-lo)*i/4),left-7,y+4,left-10);
      const x=X(xmax*i/4);
      grid(x,top,x,bottom);
      ctx.textAlign=i===4?'right':'center';ctx.fillText(pretty(xmax*i/4),x,bottom+21);
    }
    function series(sample,c,dash) {
      ctx.strokeStyle=c;ctx.lineWidth=exporting ? 2.8 : 2.2;ctx.lineJoin='round';
      ctx.beginPath();ctx.setLineDash(dash);
      sample.rows.forEach((row,i)=>{
        if (row[channel]===null) return;
        const x=X(row[0]), y=Y(row[channel]);
        if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
        if(cfg===configs.mpc && channel>2) ctx.lineTo(X(row[0]+1),y);
      });
      ctx.stroke();
    }
    series(active,color,[]);
    if(ref)series(ref,secondary,[5,5]);
  }

  function text(tag,value,css) {
    const node=document.createElement(tag);
    node.textContent=value;
    if(css)node.className=css;
    return node;
  }

  function mount(panel,id,cfg) {
    const address=incoming(id,cfg);
    const storageKey='blog.lab.v1:'+id;
    let active,ref,restore,history=[],pending,channel=1,autostore=true;
    const host=document.createElement('section');
    host.className='lab-notebook';host.setAttribute('aria-label',cfg.title+'实验记录');
    host.hidden=true;
    host.innerHTML='<div class="book-head"><strong>实验记录</strong><span class="book-state" role="status"></span></div>'+
      '<div class="book-params"></div><div class="book-actions"><button type="button" data-book="pin">设为基准</button>'+
      '<button type="button" data-book="compare">查看曲线</button><button type="button" data-book="share">复制参数链接</button>'+
      '<button type="button" data-book="history" aria-expanded="false">历史</button></div>'+
      '<input type="text" readonly hidden aria-label="手动复制参数链接">'+
      '<div class="book-history" hidden></div>'+
      '<div class="book-comparison" hidden><div class="book-channels" role="group" aria-label="选择曲线"></div>'+
      '<div class="book-legend"></div><canvas role="img"></canvas><div class="book-values"></div>'+
      '<button type="button" data-book="unpin">取消基准</button></div>'+
      '<div class="book-export"><span>下载</span><button type="button" data-book="csv">CSV 数据</button>'+
      '<button type="button" data-book="png">曲线图片</button><button type="button" data-book="report">实验报告</button></div>';
    panel.querySelector('[data-demo-stage]').append(host);
    const find=s=>host.querySelector(s);
    const button=name=>find('[data-book="'+name+'"]');
    if(window.parent!==window){
      button('share').hidden=true;
      find('.book-export').hidden=true;
    }
    const state=find('.book-state'), historyBox=find('.book-history'), comparison=find('.book-comparison');
    const canvas=find('canvas');
    try {
      const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');
      if(Array.isArray(saved))history=saved.slice(0,12).map(s=>readSample(cfg,s)).filter(Boolean);
    } catch (_) { autostore=false; }
    const key=item=>item.params.join(',');
    function save() {
      clearTimeout(pending);
      pending=null;
      if(!active)return;
      history=[active,...history.filter(item=>key(item)!==key(active))].slice(0,12);
      try {localStorage.setItem(storageKey,JSON.stringify(history));autostore=true;}
      catch (_) {autostore=false;}
      state.textContent=autostore?'已存于本机':'仅本次会话保留';
      renderHistory();
    }
    function renderHistory() {
      button('history').textContent='历史 ('+history.length+')';
      if(historyBox.hidden)return;
      historyBox.replaceChildren(text('small','自动保留最近 12 组不同参数和结果，仅存于当前浏览器。'));
      history.forEach((item,i)=>{
        const row=document.createElement('div');
        row.className='book-previous';
        const label=text('span',cfg.describe(item.params));
        label.append(text('small',new Date(item.at).toLocaleString('zh-CN')+' · '+cfg.metrics[0]+' '+pretty(item.metrics[0])));
        row.append(label);
        function option(title,fn){
          const el=text('button',title);el.type='button';el.onclick=fn;row.append(el);
        }
        option('对比',()=>pin(item));
        option('恢复',()=>{
          restore=item.params.slice();
          historyBox.hidden=true;
          button('history').setAttribute('aria-expanded','false');
          panel.querySelector('[data-demo-run]').click();
          panel.querySelector('iframe')?.scrollIntoView({block:'center',behavior:'instant'});
        });
        option('删除',()=>{
          history.splice(i,1);
          try{localStorage.setItem(storageKey,JSON.stringify(history));}catch(_){}
          renderHistory();
        });
        historyBox.append(row);
      });
    }
    function paint() {
      if (!active || comparison.hidden)return;
      const legend=find('.book-legend');
      legend.replaceChildren(text('span','当前 · '+cfg.describe(active.params)));
      if(ref)legend.append(text('span','基准 · '+cfg.describe(ref.params)));
      find('.book-channels').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i+1===channel)));
      canvas.setAttribute('aria-label',cfg.columns[channel]+'随'+cfg.columns[0]+'变化，实线为当前，虚线为基准');
      draw(canvas,cfg,channel,active,ref,false);
      const metrics=find('.book-values');
      metrics.replaceChildren();
      cfg.metrics.forEach((name,i)=>{
        const item=text('div',name);
        item.append(text('b',pretty(active.metrics[i])));
        if(ref)item.append(text('small','基准 '+pretty(ref.metrics[i])));
        metrics.append(item);
      });
      button('unpin').hidden=!ref;
    }
    function expand(show) {
      comparison.hidden=!show;
      button('compare').setAttribute('aria-expanded',String(show));
      button('compare').textContent=show?'收起曲线':ref?'对照曲线':'查看曲线';
      paint();
    }
    function pin(record) {
      ref=record;expand(true);
      state.textContent='已设基准，可调整参数';
      button('pin').textContent='更新基准';
    }
    cfg.columns.slice(1).forEach((name,i)=>{
      const el=text('button',name);el.type='button';
      el.onclick=()=>{channel=i+1;paint();};
      find('.book-channels').append(el);
    });
    button('history').onclick=()=>{
      historyBox.hidden=!historyBox.hidden;
      button('history').setAttribute('aria-expanded',String(!historyBox.hidden));
      if(!historyBox.hidden) {
        if (pending) save();
        else renderHistory();
      }
    };
    button('pin').onclick=()=>{save();pin(active);};
    button('unpin').onclick=()=>{ref=null;button('pin').textContent='设为基准';expand(true);};
    button('compare').onclick=()=>expand(comparison.hidden);
    function link() {
      const url=new URL(location.href);
      url.search='';
      url.searchParams.set('exp',id);url.searchParams.set('values',key(active));
      if(ref)url.searchParams.set('compare',key(ref));
      url.hash=cfg.anchor;
      return url.href;
    }
    const manual=find('input');
    button('share').onclick=async()=>{
      const url=link();
      try {await navigator.clipboard.writeText(url);state.textContent='已复制，打开后点运行';}
      catch(_){manual.hidden=false;manual.value=url;manual.select();state.textContent='请复制下方链接';}
    };
    function exportCanvas() {
      const output=document.createElement('canvas');
      draw(output,cfg,channel,active,ref,true);
      return output;
    }
    const file=ext=>id+'-'+Date.now()+'.'+ext;
    button('csv').onclick=()=>{
      const lines=[['组别','参数',...cfg.columns,...cfg.metrics].join(',')];
      for(const [label,sample] of [['当前',active],['基准',ref]]) {
        if(!sample)continue;
        const params='"'+cfg.describe(sample.params)+'"';
        for(const row of sample.rows)lines.push([label,params,...row,...sample.metrics].join(','));
      }
      download(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}),file('csv'));
    };
    button('png').onclick=()=>exportCanvas().toBlob(blob=>{if(blob)download(blob,file('png'));},'image/png');
    button('report').onclick=()=>{
      const report=document.implementation.createHTMLDocument(cfg.title+' · 实验报告');
      report.documentElement.lang='zh-CN';
      const meta=report.createElement('meta');meta.setAttribute('charset','utf-8');report.head.prepend(meta);
      const viewport=report.createElement('meta');viewport.name='viewport';viewport.content='width=device-width,initial-scale=1';report.head.append(viewport);
      report.head.append(text('style','body{max-width:920px;margin:5vh auto;padding:0 22px;font:16px/1.8 system-ui,sans-serif;color:#173052}img{max-width:100%;height:auto}section{border-top:1px solid #ccd9eb}h1,h2,a{color:#0869bd}a{overflow-wrap:anywhere}'));
      const page=report.body;
      page.append(text('h1',cfg.title+' · 实验报告'),text('p',cfg.note));
      for(const [label,sample] of [['当前',active],['基准',ref]]){
        if(!sample)continue;
        const block=report.createElement('section');
        block.append(text('h2',label+' · '+cfg.describe(sample.params)),text('small',new Date(sample.at).toLocaleString('zh-CN')));
        block.append(text('p',cfg.metrics.map((m,i)=>m+' '+pretty(sample.metrics[i])).join('　/　')));
        page.append(block);
      }
      const chosen=channel;
      cfg.columns.slice(1).forEach((title,i)=>{
        channel=i+1;
        const image=report.createElement('img'); image.src=exportCanvas().toDataURL(); image.alt=title;
        page.append(image);
      });
      channel=chosen;
      const source=text('a','打开实验并点「运行」复现');source.href=link();page.append(source);
      download(new Blob(['<!doctype html>'+report.documentElement.outerHTML],{type:'text/html;charset=utf-8'}),file('html'));
    };
    if(window.ResizeObserver)new ResizeObserver(paint).observe(canvas);
    else window.addEventListener('resize',paint);
    new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-mode']});
    window.addEventListener('pagehide',()=>{if(pending && active && history[0]!==active)save();});
    let first=true;
    return {
      initial(){
        const params=restore || address.params;
        const reference=first ? address.reference : null;
        first=false;restore=null;host.hidden=true;
        return {params,reference};
      },
      accept(value) {
        const sample=readSample(cfg,value);
        if(!sample)return;
        if(value.reference===true){pin(sample);return;}
        active=sample;
        host.hidden=false;manual.hidden=true;
        find('.book-params').textContent=cfg.describe(sample.params)+' · '+cfg.metrics[0]+' '+pretty(sample.metrics[0]);
        state.textContent='记录中…';
        paint();
        clearTimeout(pending);pending=setTimeout(save,700);
      }
    };
  }

  const books=new WeakMap();
  window.BlogNotebook={create(panel,id){
    if(!Object.hasOwn(configs,id))return null;
    if(!books.has(panel))books.set(panel,mount(panel,id,configs[id]));
    return books.get(panel);
  }};
  document.querySelectorAll('[data-notebook]').forEach(panel=>{
    const id=panel.dataset.notebook;
    if(!Object.hasOwn(configs,id)||!panel.querySelector('[data-demo-run]'))return;
    const addressed=incoming(id,configs[id]);
    if(!addressed.params)return;
    const msg=text('p','已带入 '+configs[id].describe(addressed.params)+'。点击「运行」加载'+(addressed.reference?'对照曲线。':'实验。'),'book-incoming');
    panel.before(msg);
    panel.querySelector('[data-demo-run]').addEventListener('click',()=>msg.remove(),{once:true});
  });
})();
