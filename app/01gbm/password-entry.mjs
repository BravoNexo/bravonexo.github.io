// The server confirms identity. These controls never sign in or grant access.
export function setupPasswordEntry({session,get,reveal}) {
  const form=get('account-form'), result=get('account-result'), error=get('account-error');
  const field=name=>get('account-'+name);
  const sections=['request','verify','complete'];
  const prompts={
    request:['Enviar código','Solicitando código…'],
    verify:['Confirmar código','Conferindo código…'],
    complete:['Salvar senha','Salvando senha…']
  };
  let flow, step, attempt, busy=false, expiry=0, timer;
  function showPasswords(visible) {
    for(const id of ['password','repeat']) field(id).type=visible?'text':'password';
    field('reveal').setAttribute('aria-label',visible?'Ocultar senhas':'Mostrar senhas');
    field('reveal').setAttribute('aria-pressed',String(visible));
  }
  function clearSecrets(){
    showPasswords(false);
    for(const id of ['code','password','repeat']) field(id).value='';
  }
  function stop(){
    clearTimeout(timer);
    void attempt?.cancel();
    attempt=null;
    clearSecrets();
    expiry=0;
    busy=false;
    error.textContent='';
  }
  function reset(){
    result.textContent='';
    if(form.hidden)return;
    stop();
    form.reset();
    form.hidden=true;
    get('login-intro').hidden=get('sign-in').hidden=get('remember-tip').hidden=false;
  }
  function back(message='',warning=false){
    const rg=field('rg').value.trim();
    reset();
    get('rg').value=/^\d{4,12}$/.test(rg)?rg:'';
    result.toggleAttribute('data-warning',warning);
    result.textContent=message;
    get(message && get('rg').value?'password':'rg').focus();
  }
  function setBusy(value){
    busy=value;
    form.setAttribute('aria-busy',String(value));
    for(const name of sections) field(name).disabled=value || step!==name;
    for(const name of ['submit','restart','back']) field(name).disabled=value;
    field('submit').textContent=prompts[step][Number(value)];
  }
  function display(next){
    step=next;
    const first=flow==='first_access';
    field('title').textContent=step==='request'?(first?'Primeiro acesso':'Esqueci minha senha'):
      step==='verify'?'Confirme seu e-mail':first?'Crie sua senha':'Redefina sua senha';
    field('hint').textContent=step==='request'?
      (first?'Se já usa o Gestão de Serviço ou o Controle de RAS, volte ao login e use a mesma senha.':
        'Informe seu RG para solicitar um código no e-mail cadastrado no Efetivo.'):
      step==='verify'?'Se os dados conferirem, você receberá um código por e-mail. Volte a esta tela para digitá-lo em até 10 minutos.':
        'Use pelo menos 8 caracteres. Escolha uma senha que só você conheça.';
    for(const name of sections) field(name).hidden=step!==name;
    field('email-row').hidden=field('email').disabled=!first;
    field('restart').hidden=step!=='verify';
    error.textContent='';
    setBusy(false);
    field(step==='complete'?'password':step==='verify'?'code':first && field('rg').validity.valid?'email':'rg').focus();
  }
  function start(selected) {
    if(busy || get('entry').hidden || get('go').disabled || !get('recovery').hidden)return;
    stop();
    flow=selected;
    try { attempt=session.beginPassword(flow); }
    catch { back('Aguarde a conferência da sua sessão antes de continuar.',true); return; }
    if(form.hidden){
      form.reset();
      field('rg').value=get('rg').value;
    }
    reveal(false);
    get('password').value='';
    get('notice').textContent=result.textContent='';
    get('login-intro').hidden=get('sign-in').hidden=get('remember-tip').hidden=true;
    form.hidden=false;
    display('request');
  }
  function expire(){
    if(!attempt || busy)return;
    start(flow);
    error.textContent='O prazo de confirmação terminou. Solicite outro código.';
  }
  function watchExpiry(until){
    clearTimeout(timer);
    expiry=until;
    timer=setTimeout(expire,Math.max(0,expiry-Date.now()));
  }
  function fail(text,id){
    error.textContent=text;
    field(id).focus();
  }
  async function submit(){
    if(!attempt || busy || form.hidden)return;
    if(expiry && Date.now()>=expiry)return expire();
    if(step==='complete'){
      if(field('password').value.length<8)return fail('Use pelo menos 8 caracteres.','password');
      if(field('password').value!==field('repeat').value)return fail('As senhas não coincidem. Confira a confirmação.','repeat');
    }
    const current=attempt;
    setBusy(true);
    error.textContent='';
    try{
      if(step==='request'){
        await current.request(field('rg').value.trim(),field('email').value);
        if(current!==attempt)return;
        watchExpiry(current.expiresAt);
        display('verify');
      }else if(step==='verify'){
        const pending=current.verify(field('code').value);
        field('code').value='';
        await pending;
        if(current!==attempt)return;
        watchExpiry(current.expiresAt);
        display('complete');
      }else{
        const pending=current.complete(field('password').value,field('repeat').value);
        clearSecrets();
        const status=await pending;
        if(current!==attempt)return;
        back(status==='same_password'?'Essa já é sua senha atual. Entre com o RG e essa senha.':
          'Senha salva. Entre com seu RG e a nova senha. Se já houver pré-autorização, a liberação será conferida ao entrar.');
      }
    } catch(e){
      if(current!==attempt)return;
      setBusy(false);
      if(e.code==='EXPIRED')return expire();
      if(step==='complete'){
        back('Não foi possível confirmar a alteração. Tente entrar com a nova senha. Se precisar, procure a administração antes de repetir o pedido.',true);
      }else if(expiry && Date.now()>=expiry)expire();
      else if(step==='verify' && e.code==='INVALID'){
        fail('Código inválido ou vencido. Confira o último e-mail ou solicite outro código.','code');
      }else if(e.code==='BUSY'){
        error.textContent='Muitas tentativas. Aguarde alguns minutos antes de tentar de novo.';
      }else if(step==='request'){
        if(e.code==='INVALID')fail('Confira os dados informados.',flow==='first_access'?'email':'rg');
        else error.textContent='Não foi possível confirmar o pedido. Aguarde um momento antes de tentar novamente.';
      }else{
        start(flow);
        error.textContent='Não foi possível confirmar o código. Solicite outro para continuar.';
      }
    }
  }
  get('first-access').addEventListener('click',()=>start('first_access'));
  get('forgot-password').addEventListener('click',()=>start('recovery'));
  field('reveal').addEventListener('click',()=>showPasswords(field('password').type==='password'));
  field('restart').addEventListener('click',()=>start(flow));
  field('back').addEventListener('click',()=>back());
  form.addEventListener('submit',event=>{event.preventDefault();void submit();});
  return {reset};
}
