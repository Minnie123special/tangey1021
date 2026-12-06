// NicoNico Manga for Venera / VeneraX — diagnostic 0.1.9
// Official WebView sign-in experiment; no paywall or protected image decoding.
// Venera API: https://github.com/venera-app/venera/blob/master/doc/comic_source.md
class NicoNicoManga extends ComicSource {
    name = 'NicoNico 漫畫 0.1.9';
    key = 'niconico_manga_beta';
    version = '0.1.9';
    minAppVersion = '1.0.0';
    url = '';
    base = 'https://manga.nicovideo.jp';
    headers = {'Accept': 'text/html,application/xhtml+xml,application/json', 'Accept-Language': 'ja,en;q=0.8'};

    // Let the host handle official sign-in and session storage. Never log credentials.
    account = {
        loginWithWebview: {
            url: 'https://account.nicovideo.jp/my/account',
            checkStatus: (url, title) => {
                const u = String(url || '');
                const t = String(title || '');
                return /^https:\/\/account\.nicovideo\.jp\/my\/account\/?(?:[?#].*)?$/.test(u)
                    && /アカウント設定|アカウント情報|account settings/i.test(t)
                    && !/ログイン|サインイン|login|sign in/i.test(t);
            },
            onLoginSuccess: () => {
                console.log('[NicoNico 0.1.9] official account page reached; manga session still to be tested');
            }
        },
        logout: () => {
            for (const url of [this.base, 'https://sp.manga.nicovideo.jp', 'https://account.nicovideo.jp']) {
                Network.deleteCookies(url);
            }
        }
    };
    cookieCount(url) {
        try { return Network.getCookies(url).length; } catch (_) { return '?'; }
    }
    sessionSummary() {
        return 'desktopCookies='+this.cookieCount(this.base)+' mobileCookies='+this.cookieCount('https://sp.manga.nicovideo.jp')+' accountCookies='+this.cookieCount('https://account.nicovideo.jp');
    }
    async get(url, extra = {}) {
        const r = await Network.get(url, {...this.headers, ...extra});
        if (r.status !== 200) throw new Error('NicoNico HTTP ' + r.status + ': ' + url.split('?')[0]);
        return r.body;
    }
    clean(v) { return String(v || '').replace(/\s+/g, ' ').trim(); }
    attr(el, key) { return el ? (el.attributes[key] || '') : ''; }
    meta(doc, name) { return this.attr(doc.querySelector('meta[property="' + name + '"],meta[name="' + name + '"]'), 'content'); }
    absolute(v, origin = this.base) {
        if (typeof v !== 'string') return '';
        if (v.startsWith('//')) v = 'https:' + v;
        else if (v.startsWith('/') && !v.startsWith('//')) v = origin + v;
        return /^https:\/\//i.test(v) ? v : '';
    }
    seriesId(value) {
        const s = String(value || '').trim();
        const m = s.match(/^(?:https?:\/\/(?:sp\.manga|manga|seiga)\.nicovideo\.jp)?\/comic\/(\d+)(?:[/?#].*)?$/i);
        return m ? m[1] : /^(?:comic\s*[:#]?\s*)?\d+$/i.test(s) ? s.match(/\d+$/)[0] : null;
    }
    episodeId(value) {
        const m = String(value || '').match(/^(?:https?:\/\/(?:sp\.manga|manga|seiga)\.nicovideo\.jp)?\/watch\/(mg\d+)(?:[/?#].*)?$/i);
        return m ? m[1] : /^mg\d+$/.test(String(value)) ? String(value) : null;
    }
    episodeNumber(label) {
        const m=String(label||'').match(/^第\s*([0-9０-９]+(?:[.．][0-9０-９]+)?)\s*話/);
        if(!m)return null;
        return Number(m[1].replace(/[０-９]/g,c=>String(c.charCodeAt(0)-65296)).replace('．','.'));
    }
    chapterLabel(raw,seriesTitle) {
        let v=this.clean(raw).replace(/\s*[-–|｜]\s*ニコニコ漫画.*$/,'');
        if(seriesTitle&&v.startsWith(seriesTitle)) v=v.slice(seriesTitle.length).replace(/^[\s:：/／|｜-]+/,'');
        v=v.replace(/\s+[／/]\s+[^／/]+$/,'').replace(/\s+[0-9０-９]+\s*(?:ページ|頁|页|pages?)$/i,'').trim();
        if(!v||v.length>180||/^(?:mg\d+|[0-9０-９,.]+(?:\s*(?:ページ|頁|页|pages?|件|回|人))?|\d{4}[/-]\d{1,2}[/-]\d{1,2}.*|(?:今すぐ)?読む|試し読み|続きを読む|無料|有料|ログイン|ログインしてください|サインイン|次の話|前の話|もっと見る|エラー|ニコニコ漫画)$/i.test(v))return '';
        if(/^(?:最新話|更新日|閲覧数|コメント数|お気に入り)[:：]/.test(v))return '';
        if(/ログイン|アクセス制限|Access Denied|Forbidden/i.test(v))return '';
        return v;
    }
    async detail(id, resolveTitles = false) {
        const sid = this.seriesId(id);
        if (!sid) throw new Error('無效作品 ID');
        const doc = new HtmlDocument(await this.get(this.base + '/comic/' + sid));
        try {
            const title = this.clean(this.meta(doc,'og:title') || (doc.querySelector('h1') || {}).text || (doc.querySelector('title') || {}).text).replace(/\s*[-–|｜]\s*ニコニコ漫画.*$/, '');
            const description = this.meta(doc,'og:description') || this.meta(doc,'description');
            if (!title || /^(ニコニコ漫画|エラー|ログイン)$/.test(title)) throw new Error('無法讀取作品資料，可能是動態網頁或登入限制。');
            const entries = new Map();
            for (const a of doc.querySelectorAll('a[href*="/watch/mg"]')) {
                const ep = this.episodeId(this.attr(a,'href'));
                if (!ep) continue;
                if (!entries.has(ep)) entries.set(ep, {label:'',score:0});
                const entry=entries.get(ep);
                const offer=(raw,weight)=>{
                    const label=this.chapterLabel(raw,title);
                    if(!label) return;
                    const score=weight+(this.episodeNumber(label)!==null?100:0)+(/^[【［「『]/.test(label)?20:0);
                    if(score>entry.score){entry.label=label;entry.score=score;}
                };
                offer(this.attr(a,'title'),35);
                offer(this.attr(a,'aria-label'),30);
                offer(a.text,20);
                for(const el of a.querySelectorAll('img[alt],img[title]')) {
                    offer(this.attr(el,'alt'),15); offer(this.attr(el,'title'),15);
                }
                // Look only inside a single-episode card, never borrow a nearby episode's title.
                let parent=a.parent;
                for(let level=0;parent&&level<4;level++,parent=parent.parent){
                    const ids=new Set(parent.querySelectorAll('a[href*="/watch/mg"]').map(x=>this.episodeId(this.attr(x,'href'))).filter(Boolean));
                    if(ids.size!==1||!ids.has(ep)) break;
                    for(const el of parent.querySelectorAll('.episode_title,.episode-title,.episodeTitle,.episode_name,.episode-name,.title,h2,h3,h4')) offer(el.text,45);
                }
            }
            // Search only needs metadata. Resolve uncertain labels on the details screen.
            if(resolveTitles){
                const missing=Array.from(entries.entries()).filter(([,x])=>x.score<100).slice(0,40);
                let cursor=0;
                const worker=async()=>{
                    while(cursor<missing.length){
                        const [ep,entry]=missing[cursor++];
                        let d;
                        try {
                            d=new HtmlDocument(await this.get(this.base+'/watch/'+ep));
                            const raw=this.meta(d,'og:title')||(d.querySelector('title')||{}).text;
                            const label=this.chapterLabel(raw,title);
                            if(label){entry.label=label;entry.score=200;}
                        } catch(_) {} finally {if(d)d.dispose();}
                    }
                };
                await Promise.all(Array.from({length:Math.min(3,missing.length)},worker));
                console.log('[NicoNico 0.1.9 Chapters] total='+entries.size+' titleLookup='+missing.length+' unresolved='+Array.from(entries.values()).filter(x=>!x.label).length);
            }
            const chapters={};
            // Keep website order; VeneraX already provides a reverse-order switch.
            for(const [ep,entry] of entries) chapters[ep]=entry.label||ep;
            return {id:sid,title,description,cover:this.absolute(this.meta(doc,'og:image')),chapters};
        } finally { doc.dispose(); }
    }
    async list(url, page) {
        const doc = new HtmlDocument(await this.get(url));
        try {
            const items = new Map();
            for (const a of doc.querySelectorAll('a[href*="/comic/"]')) {
                const id = this.seriesId(this.attr(a,'href'));
                if (!id) continue;
                const img = a.querySelector('img');
                const title = this.clean(this.attr(img,'alt') || this.attr(a,'title') || a.text);
                const cover = this.absolute(this.attr(img,'data-src') || this.attr(img,'src'));
                const prev = items.get(id);
                if (!prev || (!prev.cover && cover)) items.set(id, {id,title:title || (prev && prev.title) || ('作品 ' + id),cover:cover || (prev && prev.cover) || '',tags:[]});
            }
            const next = doc.querySelector('a[rel="next"]') || doc.querySelector('a[href*="page=' + (page+1) + '"]');
            return {comics:Array.from(items.values()).map(x=>new Comic(x)),maxPage:next?page+1:page};
        } finally {doc.dispose();}
    }
    async query(keyword,page) {
        const q = this.clean(keyword);
        page = Math.max(1, Number(page) || 1);
        console.log("[NicoNico 0.1.9] search page="+page+" directId="+String(this.seriesId(q)||"no"));
        if (!q) return this.browse(page);
        const sid = this.seriesId(q);
        if (sid) {
            let d;
            try { d = await this.detail(sid); } catch(e) { console.log("[NicoNico 0.1.9] ID lookup failed: "+String(e)); throw new Error("作品 ID "+sid+" 查詢失敗："+String(e)); }
            console.log("[NicoNico 0.1.9] ID lookup OK; chapters="+Object.keys(d.chapters).length);
            return {comics:[new Comic({id:sid,title:d.title,cover:d.cover,description:d.description,tags:[]})],maxPage:1};
        }
        // Legacy documented search API; availability on current service is unverified.
        const limit=20;
        const url='https://api.search.nicovideo.jp/api/v2/manga/contents/search?q='+encodeURIComponent(q)+'&targets=title&fields=contentId,title,description&_sort=-viewCounter&_offset='+((page-1)*limit)+'&_limit='+limit+'&_context=venerax-nicomanga';
        try {
            const raw=JSON.parse(await this.get(url,{'Accept':'application/json','User-Agent':'VeneraX-NicoManga/0.1'}));
            if (!Array.isArray(raw.data)) throw new Error('搜尋 API 格式已變更');
            const comics=raw.data.map(x=>({id:this.seriesId(String(x.contentId || '')),title:x.title,description:x.description || '',cover:'',tags:[]})).filter(x=>x.id && x.title).map(x=>new Comic(x));
            if (raw.data.length && !comics.length) throw new Error('搜尋結果 ID 格式已變更');
            return {comics,maxPage:Math.max(page,Math.ceil(Number(raw.meta && raw.meta.totalCount || 0)/limit))};
        } catch(e) {
            throw new Error('關鍵字搜尋失敗：'+String(e)+'。可先搜尋作品網址或數字 ID。');
        }
    }
    async browse(page) {
        const out=await this.list(this.base+'/manga/list?sort=manga_created_a&page='+page,page);
        if (!out.comics.length && page===1) throw new Error('作品列表未取得資料：網站可能需要 JavaScript 動態渲染。請改用作品網址搜尋。');
        return out;
    }
    explore = [{title:'作品列表（實驗）',type:'multiPageComicList',load:async page=>this.browse(page)}];
    search = {load:async (keyword,options,page)=>this.query(keyword,page),optionList:[],enableTagsSuggestions:false};
    inspectNext(raw) {
        // Parse JSON arguments without evaluating any remote JavaScript.
        const text=String(raw), chunks=[];
        let calls=0, failures=0, skipped=0, records=0;
        const re=/(?:self\.)?__next_f\.push\(\s*(?=\[)/g;
        for (const m of text.matchAll(re)) {
            calls++;
            const start=m.index+m[0].length;
            let end=start, depth=0, quoted=false, escape=false;
            for (;end<text.length;end++) {
                const c=text[end];
                if (quoted) {
                    if (escape) escape=false;
                    else if (c==='\\') escape=true;
                    else if (c==='"') quoted=false;
                    continue;
                }
                if(c==='"') quoted=true;
                else if(c==='[') depth++;
                else if(c===']' && --depth===0) {end++;break;}
            }
            try {
                if(depth!==0 || !/^\s*\)/.test(text.slice(end,end+50))) throw Error('invalid argument');
                const a=JSON.parse(text.slice(start,end));
                if(a[0]===1 && typeof a[1]==='string') chunks.push(a[1]);
                else skipped++;
            } catch(_) { failures++; }
        }
        const data=chunks.join(''), roots=[], keys=new Map(), shapes=new Map();
        // Flight is a record stream, not a single JSON document. Parse plain JSON records only.
        for(const line of data.split('\n')) {
            const m=line.match(/^[0-9a-f]+:([\[{].*)$/i);
            if(!m) continue;
            try { roots.push(JSON.parse(m[1])); records++; } catch(_) {}
        }
        const relevant=/^(?:pages?|pageList|pageImages?|pageCount|pageIndex|pageNumber|image(?:s|Url|Urls|List|Width|Height)?|imageData|imagePath|episode(?:Id|Data|Info)?|comic(?:Id|Data|Info)?|reader(?:Data|Info)?|viewer(?:Data|Info|Type)?|content(?:Id|Data|Info)?|manifest|src|url|width|height|isFree|isReadable|isAvailable|isPurchased|requiresLogin|isEncrypted|isProtected|drm|canvas)$/i;
        for(const m of data.matchAll(/"([A-Za-z][A-Za-z0-9_]{0,65})"\s*:/g)) if(relevant.test(m[1])) keys.set(m[1],(keys.get(m[1])||0)+1);
        // Only accept a complete explicit public page list with an affirmative readability flag.
        // No private endpoints, decryption, authentication bypass, or generic URL scraping.
        const lists=[];
        let visited=0;
        const blocked=o=>o.isProtected===true||o.isEncrypted===true||o.requiresLogin===true||o.isReadable===false||o.isFree===false||o.isAvailable===false||o.isPurchased===false||Boolean(o.drm);
        const walk=(o,depth=0,permitted=false,denied=false)=>{
            if(!o||typeof o!=='object'||depth>35||++visited>30000) return;
            denied=denied||blocked(o);
            permitted=permitted||(o.isFree===true&&o.isReadable===true);
            if(Array.isArray(o)){for(const x of o)walk(x,depth+1,permitted,denied);return;}
            for(const [k,v] of Object.entries(o)) {
                if(relevant.test(k)&&Array.isArray(v)) {
                    const fields=v[0]&&typeof v[0]==='object'?Object.keys(v[0]).filter(x=>relevant.test(x)).sort().join('/'):'scalar';
                    const shape=k+'['+v.length+']:'+fields;
                    shapes.set(shape,(shapes.get(shape)||0)+1);
                }
                if(/^(?:pages|pageList|pageImages)$/i.test(k)&&Array.isArray(v)&&v.length&&permitted&&!denied) {
                    const count=Number(o.pageCount)||v.length;
                    const images=v.map(x=>{
                        if(!x||typeof x!=='object'||blocked(x))return '';
                        const u=x.imageUrl||x.src||x.url||'';
                        // Plain, unsigned HTTPS image file on the official site's domain only.
                        return typeof u==='string'&&/^https:\/\/(?:[a-z0-9-]+\.)*nicovideo\.jp\/[^?#]+\.(?:png|jpe?g|webp)$/i.test(u)&&!/(?:drm|encrypt|decrypt|token|protected)/i.test(u)?u:'';
                    });
                    if(images.length===count&&images.every(Boolean)&&new Set(images).size===images.length) lists.push(images);
                }
                walk(v,depth+1,permitted,denied);
            }
        };
        for(const root of roots)walk(root);
        const fields=Array.from(keys.entries()).sort((a,b)=>a[0].localeCompare(b[0])).map(([k,n])=>k+'='+n).join(',')||'none';
        const shape=Array.from(shapes.keys()).slice(0,20).join(',')||'none';
        const images=lists.length===1?lists[0]:[];
        return {images,summary:'flightCalls='+calls+' chunks='+chunks.length+' parseFailures='+failures+' skipped='+skipped+' flightChars='+data.length+' records='+records+' fields='+fields+' arrays='+shape+' publicPages='+images.length};
    }
    parsePublicReader(raw, origin = this.base) {
        const doc=new HtmlDocument(raw);
        try {
            const title=this.clean((doc.querySelector('title')||{}).text).slice(0,100);
            const restricted=/^(?:ログイン|アクセス制限|403 Forbidden|Access Denied)(?:\s|$|[|｜])/i.test(title);
            const head=doc.querySelector('#full_watch_head_bar');
            const expected=Number(this.attr(head,'data-page-count'))||0;
            const marked=doc.querySelectorAll('img[data-page-number],img[data-page-index]');
            const lazy=doc.querySelectorAll('img.lazyload[data-original]');
            // Preserve document order; only known explicit reader markers, not covers or UI assets.
            const candidates=marked.length?marked:lazy;
            const images=[];
            let protectedCount=0;
            for(const el of candidates){
                const src=this.absolute(this.attr(el,'data-original')||this.attr(el,'data-src')||this.attr(el,'src'), origin);
                if(!src) continue;
                if(/(?:drm|encrypted|decrypt)/i.test(src)){protectedCount++;continue;}
                if(!images.includes(src)) images.push(src);
            }
            const scriptNames=doc.querySelectorAll('script[src]').map(el=>this.attr(el,'src').split(/[?#]/)[0].split('/').pop()).filter(Boolean).slice(0,12).join(',');
            const summary='title='+title+' expected='+(expected||'?')+' img='+doc.querySelectorAll('img').length+' marked='+marked.length+' lazy='+lazy.length+' public='+images.length+' bytes='+String(raw).length;
            console.log('[NicoNico 0.1.9] scripts='+scriptNames);
            if(expected && images.length!==expected) return {images:[],protected:protectedCount>0,restricted,summary:summary+' countMismatch=1'};
            return {images,protected:protectedCount>0,restricted,summary,scriptNames,counts:'img='+doc.querySelectorAll('img').length+' scripts='+doc.querySelectorAll('script').length+' pages='+images.length};
        } finally {doc.dispose();}
    }
    comic = {
        loadInfo:async id=>{
            const d=await this.detail(id,true);
            return new ComicDetails({title:d.title,cover:d.cover,description:d.description,tags:{},chapters:d.chapters,url:this.base+'/comic/'+d.id});
        },
        loadEp:async (comicId,epId)=>{
            const ep=this.episodeId(epId);
            if (!ep) throw new Error('無效章節 ID');
            const url=this.base+'/watch/'+ep;
            this.lastEpisodeUrl=url;
            try { if (typeof this.saveData==='function') this.saveData('lastEpisodeUrl',url); } catch (_) {}
            const mobileOrigin='https://sp.manga.nicovideo.jp';
            const mobileUA='Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
            console.log('[NicoNico 0.1.9 Session] '+this.sessionSummary());
            const variants=[
                ['desktop',this.base,{}],
                ['mobile',mobileOrigin,{'User-Agent':mobileUA}]
            ];
            const reports=[];
            for(const [kind,origin,headers] of variants){
                let raw;
                try {raw=await this.get(origin+'/watch/'+ep,headers);}
                catch(e){
                    if(/HTTP (?:401|403|451)\b/.test(String(e))) throw e;
                    reports.push(kind+': '+String(e).slice(0,90));
                    console.log('[NicoNico 0.1.9] '+kind+' '+String(e));
                    continue;
                }
                console.log('[NicoNico 0.1.9 Reader] '+kind+' verticalPlayer='+(/vertical_player2\.min\.js/i.test(raw)?1:0));
                const next=kind==='mobile'?this.inspectNext(raw):null;
                if(next) console.log('[NicoNico 0.1.9 Next] '+ep+' '+next.summary);
                const out=this.parsePublicReader(raw,origin);
                reports.push(kind+': '+(out.counts||'count mismatch'));
                console.log('[NicoNico 0.1.9] '+ep+' '+kind+' '+out.summary+' scripts='+(out.scriptNames||''));
                if(out.protected||out.restricted) throw new Error('頁面顯示保護或閱讀限制，請使用原站：'+url);
                if(!out.images.length && next && next.images.length) out.images=next.images;
                if(out.images.length){
                    this.readerOrigins=this.readerOrigins||{};
                    this.readerOrigins[ep]=origin;
                    return {images:out.images};
                }
            }
            throw new Error('0.1.9 '+ep+' 無頁圖。'+reports.join(' | ')+'。請先確認已在漫畫源登入官方帳號，再查看 Session/Reader 診斷。');
        },
        onImageLoad:(url,comicId,epId)=>({headers:{'Referer':((this.readerOrigins||{})[epId]||this.base)+'/watch/'+epId}}),
        idMatch:'^\\d+$',
        link:{domains:['manga.nicovideo.jp','sp.manga.nicovideo.jp','seiga.nicovideo.jp'],linkToId:url=>this.seriesId(url)},
        enableTagsTranslate:false
    };
    settings = {
        session:{title:'登入狀態診斷（僅 Cookie 數量）',type:'callback',buttonText:'檢查',callback:()=>UI.showMessage(this.sessionSummary())},
        lastEpisode:{title:'使用瀏覽器閱讀最近章節',type:'callback',buttonText:'開啟',callback:()=>{
            let saved='';
            try {if(typeof this.loadData==='function') saved=this.loadData('lastEpisodeUrl');} catch(_){}
            const ep=this.episodeId(this.lastEpisodeUrl||saved||'');
            if(ep) UI.launchUrl(this.base+'/watch/'+ep);
            else UI.showMessage('請先在 VeneraX 點選一個漫畫章節。');
        }},
        website:{title:'開啟 NicoNico 官網',type:'callback',buttonText:'開啟',callback:()=>UI.launchUrl(this.base)},
        diagnostic:{title:'測試網站連線',type:'callback',buttonText:'測試',callback:async()=>{
            try {const d=await this.browse(1);UI.showMessage('取得 '+d.comics.length+' 筆作品');}
            catch(e){UI.showMessage(String(e));}
        }}
    };
}
