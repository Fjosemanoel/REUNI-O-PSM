(function(global){
  'use strict';
  const normalize=value=>String(value??'').trim();
  const key=value=>normalize(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const schemas={
    psm:{
      fDataNota:['Data da nota','Criado em','Data'],
      fOrdem:['Ordem','OS','Nota / OS','Ordem de manutenção'],
      fDescricao:['Descrição','Texto breve','Atividade','O que'],
      fArea:['Área','Localização','Área / Localização'],
      fOficina:['Oficina','CenTrabPrinc','Centro de trabalho principal'],
      fEquipamento:['Equipamento','TAG','Equipamento / TAG','Loc.instalação'],
      fQpp:['Classificação','QPP'],fTipoOrdem:['Tipo da ordem','Tipo'],
      fDuracao:['Duração','Duração (h)','Duração normal'],fMO:['Mão de obra','M.O.','Número'],
      fCusto:['Custo','Custo (R$)','Valor total'],fGrupo:['Grupo planejador','Grupo planej.','Grupo'],
      fCriticidade:['Criticidade','Código ABC'],fPrioridade:['Prioridade'],
      fStatus:['Status'],fObs:['Observações','Observação','Obs']
    },
    proman:{
      promanActivityPlant:['Unidade','Planta'],promanActivityDate:['Data','Data de abertura'],
      promanActivityTag:['TAG','Equipamento'],promanActivityWhat:['O que','O que será feito','Descrição','Atividade','Ação'],
      promanActivityWho:['Quem','Responsável'],promanActivityDeadline:['Prazo','Data limite'],
      promanActivityCompletionDate:['Data de conclusão','Conclusão'],promanActivityStatus:['Status'],
      promanActivityType:['Tipo','Tipo de atividade'],promanActivityOs:['Nota / OS','Nota','OS','Ordem'],
      promanActivityNotes:['Observações','Observação','Obs']
    }
  };
  const positions={
    psm:['fDataNota','fOrdem','fDescricao','fArea','fOficina','fEquipamento','fMO','fDuracao','_hh','fCusto','fQpp','fTipoOrdem','fObs'],
    proman:['promanActivityPlant','promanActivityDate','promanActivityTag','promanActivityWhat','promanActivityWho','promanActivityDeadline','promanActivityCompletionDate','promanActivityStatus','promanActivityType','promanActivityOs','promanActivityNotes']
  };
  const sapOrderHeader=['Centro','Ordem','Texto breve','Prioridade','CenTrabPrinc.','Grupo planej.','Tipo ativid.PM','Status usuário','Status sistema','Equipamento','CondInstal','Loc.instalação','Localização','Código ABC','Plano manut.','Tipo de ordem'];
  const sapHeaderKeys=new Set(['CENTRABPRINC','GRUPOPLANEJ','TIPOATIVIDPM','LOCINSTALACAO','CONDINSTAL','STATUSUSUARIO','STATUSSISTEMA']);
  const orderNumber=value=>/^\d{6,}$/.test(value||'');
  const isLocation=value=>/[A-Z]/i.test(value||'')||/^\d{4,}/.test(value||'');

  function sapPositionalRow(values){
    // Both SAP order exports start with the same fields. IW38 and IW39
    // interchange the installation location and installation condition.
    const hasCenter=/^\d{4}$/.test(values[0])&&orderNumber(values[1]);
    const row=hasCenter?values:['',...values];
    if(!orderNumber(row[1])||!row[2]||!/^(?:\d{0,2}|\+)$/.test(row[3]||'')||!/[A-Z]/i.test(row[4]||''))return null;
    if(!hasCenter&&(row.length<13||!/^\w{0,4}$/.test(row[5]||'')))return null;
    if(row.length<6)return null;
    const header=sapOrderHeader.slice();
    if(isLocation(row[10])&&!isLocation(row[11]))[header[10],header[11]]=[header[11],header[10]];
    return {header,row};
  }

  function readSapFields(header,row){
    const columns=new Map(header.map((label,index)=>[key(label),row[index]]));
    const get=(...labels)=>labels.map(label=>columns.get(key(label))).find(value=>normalize(value))||'';
    const fields={
      fOrdem:get('Ordem','OS','Ordem de manutenção'),fDescricao:get('Texto breve','Descrição'),
      fPrioridade:get('Prioridade'),fOficina:get('CenTrabPrinc','Centro de trabalho principal','Oficina'),
      fGrupo:get('Grupo planej.','Grp.plnj.PM','Grupo planejador'),fArea:get('Localização','Área'),
      fEquipamento:get('Loc.instalação','Local de instalação','Loc. de instalação','TAG','Equipamento / TAG'),
      fCriticidade:get('Código ABC','Criticidade'),
      fStatus:[get('Status usuário','Status do usuário'),get('Status sistema','Status do sistema')].filter(Boolean).join(' · ')
    };
    return Object.fromEntries(Object.entries(fields).filter(([,value])=>normalize(value)));
  }

  function completeOrder(fields){
    if(!fields.fOrdem)return fields;
    const imported=global.lookupPastedOrder?.(fields.fOrdem)||{};
    return {...imported,...fields};
  }

  function parse(text,kind){
    const schema=schemas[kind], aliases=new Map();
    for(const [field,labels] of Object.entries(schema))for(const label of labels)aliases.set(key(label),field);
    const lines=String(text??'').replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n');
    let fields={};
    const delimiter=lines.some(line=>line.includes('\t'))?'\t':lines.some(line=>line.includes(';'))?';':null;
    if(delimiter){
      const rows=lines.filter(line=>line.trim()).map(line=>line.split(delimiter).map(normalize));
      const header=rows[0]?.map(value=>aliases.get(key(value)));
      const sapHeader=rows[0]?.some(value=>sapHeaderKeys.has(key(value)))&&rows[0].some(value=>['ORDEM','OS','ORDEMDEMANUTENCAO'].includes(key(value)));
      if(rows.length>1&&(header.filter(Boolean).length>=2||sapHeader)){
        if(rows.length>2)throw Error('Cole apenas uma atividade por vez, com o cabeçalho e a linha de dados.');
        header.forEach((field,index)=>{if(field&&rows[1][index])fields[field]=rows[1][index];});
        if(sapHeader){
          const sap=readSapFields(rows[0],rows[1]);
          if(kind==='psm'){
            // A SAP equipment number is distinct from the functional location used by PSM.
            delete fields.fEquipamento;
            fields=completeOrder({...fields,...sap});
          }else{
            delete fields.promanActivityTag;
            const mapped=completeOrder(sap);
            if(mapped.fEquipamento)fields.promanActivityTag=mapped.fEquipamento;
            if(sap.fDescricao)fields.promanActivityWhat=sap.fDescricao;
            if(sap.fOrdem)fields.promanActivityOs=sap.fOrdem;
          }
        }
      }else if(rows.length===1){
        const values=rows[0];
        const sap=sapPositionalRow(values);
        if(sap){
          const mapped=completeOrder(readSapFields(sap.header,sap.row));
          if(kind==='psm')return mapped;
          return Object.fromEntries(Object.entries({promanActivityOs:mapped.fOrdem,promanActivityWhat:mapped.fDescricao,promanActivityTag:mapped.fEquipamento}).filter(([,value])=>normalize(value)));
        }
        const order=positions[kind].slice();
        if(values.length===order.length+1&&/^\d+$/.test(values[0])&&!orderNumber(values[0]))values.shift();
        if(kind==='psm'&&orderNumber(values[0]))order.shift();
        if(kind==='proman'&&values.length<order.length&&/\d{1,4}[/.\-]\d/.test(values[0]))order.shift();
        if(kind==='proman'&&values.length===order.length-1&&/^(NO PRAZO|EM ANDAMENTO|PENDENTE|ATRASADA|CONCLU[ÍI]DA|CANCELADA)$/i.test(values[6]||''))order.splice(6,1);
        if(values.length>=3)values.forEach((value,index)=>{if(order[index]&&order[index]!=='_hh'&&value)fields[order[index]]=value;});
      }
    }
    if(!Object.keys(fields).length){
      let last='';
      for(const line of lines){
        const m=line.match(/^\s*([^:]+):\s*(.*)$/);
        const field=m&&aliases.get(key(m[1]));
        if(field){last=field;if(normalize(m[2]))fields[field]=normalize(m[2]);}
        else if(last&&line.trim()&&/Obs|Notes|Descricao|What/.test(last)){fields[last]=[fields[last],line.trim()].filter(Boolean).join('\n');}
      }
    }
    if(!Object.keys(fields).length)throw Error('Não consegui identificar os campos. Cole uma linha de Excel ou texto com rótulos, como OS: 123456789 e Descrição: Revisão.');
    return fields;
  }
  function apply(fields){
    let count=0;
    const skipped=[];
    for(const [id,raw] of Object.entries(fields)){
      const control=document.getElementById(id);
      if(!control||!normalize(raw))continue;
      let value=raw;
      if(control.type==='date'||id==='fDataNota'){
        value=global.PSMSapImport.dateISO(raw);
        if(!value){skipped.push(id);continue;}
        if(id==='fDataNota')value=value.split('-').reverse().join('/');
      }else if(id==='fCusto'){
        value=normalize(raw).replace(/R\s*\$/gi,'').replace(/\s/g,'');
        if(value.includes(',')&&value.includes('.'))value=value.lastIndexOf(',')>value.lastIndexOf('.')?value.replace(/\./g,'').replace(',','.'):value.replace(/,/g,'');
        else value=value.replace(',','.');
        if(!value||!Number.isFinite(Number(value))){skipped.push(id);continue;}
        value=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value));
      }else if(control.type==='number'){
        value=normalize(raw).replace(/\s/g,'');
        if(value.includes(','))value=value.replace(/\./g,'').replace(',','.');
        if(!Number.isFinite(Number(value))){skipped.push(id);continue;}
      }else if(control.tagName==='SELECT'){
        const option=[...control.options].find(option=>key(option.value)===key(value)||key(option.textContent)===key(value));
        if(!option){skipped.push(id);continue;}
        value=option.value;
      }else if(id==='fOficina')value=normalize(raw).toUpperCase();
      control.value=value;count++;
    }
    return {count,skipped};
  }
  function wire(){
    const dialog=document.getElementById('activityPasteDialog'),input=document.getElementById('activityPasteText'),feedback=document.getElementById('activityPasteFeedback');
    let kind='psm';
    const previousPaste=new WeakMap();
    const open=target=>{
      kind=target;input.value='';feedback.textContent='';
      document.getElementById('activityPasteHint').textContent=target==='psm'
        ?'Cole uma linha completa do SAP IW39/IW38 ou da tabela de ordens PSM. Para colunas em outra ordem, inclua o cabeçalho. As informações complementares são consultadas pela OS.'
        :'Cole uma linha do SAP IW39/IW38 ou uma linha da tabela PROMAN. Para colunas em outra ordem, inclua o cabeçalho.';
      dialog.showModal();input.focus();
    };
    document.getElementById('btnPastePsmActivity').addEventListener('click',()=>open('psm'));
    document.getElementById('btnPastePromanActivity').addEventListener('click',()=>open('proman'));
    document.getElementById('btnCancelActivityPaste').addEventListener('click',()=>dialog.close());
    document.getElementById('btnApplyActivityPaste').addEventListener('click',()=>{
      try{
        const fields=parse(input.value,kind);
        const form=document.getElementById(kind==='psm'?'activityForm':'promanActivityForm');
        const before=Object.fromEntries(Object.keys(schemas[kind]).map(id=>[id,document.getElementById(id).value]));
        const result=apply(fields);
        if(!result.count)throw Error('Nenhum campo pôde ser preenchido. Verifique os valores colados.');
        if(kind==='psm')global.calculateActivityHHPreview?.();
        else document.getElementById('promanActivityDeadline').dispatchEvent(new Event('change',{bubbles:true}));
        previousPaste.set(form,{before,after:Object.fromEntries(Object.keys(before).map(id=>[id,document.getElementById(id).value]))});
        dialog.close();
        global.toast?.(result.count+' campo(s) preenchido(s). Confira os dados antes de salvar.'+(result.skipped.length?' Alguns valores precisam de revisão.':''));
      }catch(error){feedback.textContent=error.message;}
    });
    for(const id of ['activityForm','promanActivityForm']){
      const form=document.getElementById(id);
      form.addEventListener('reset',()=>previousPaste.delete(form));
      form.addEventListener('submit',()=>previousPaste.delete(form));
      form.addEventListener('keydown',event=>{
        if(!(event.ctrlKey||event.metaKey)||event.shiftKey||event.altKey||event.key.toLowerCase()!=='z')return;
        const entry=previousPaste.get(form);
        if(!entry||!Object.entries(entry.after).every(([id,value])=>document.getElementById(id).value===value))return;
        event.preventDefault();
        for(const [id,value] of Object.entries(entry.before))document.getElementById(id).value=value;
        previousPaste.delete(form);
        if(id==='activityForm')global.calculateActivityHHPreview?.();
        global.toast?.('Colagem desfeita.');
      });
    }
  }
  global.PSMActivityPaste=Object.freeze({wire,parse,apply});
})(window);
