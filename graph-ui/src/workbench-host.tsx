// Entity: Agent Integration
// Relationship: Mounts the shared CodeForest workspace into a host's native surface.
import {createRoot, type Root} from 'react-dom/client';
import CodeForestApp, {type NativeContext} from './codeforest/CodeForestApp';
import {bindWorkspace,bindWorkspaceHost,clearWorkspaceHost,type WorkspaceHost} from './codeforest/api';
import appCss from './codeforest/CodeForestApp.css?inline';
import navigationCss from './codeforest/GraphNavigation.css?inline';
import goalCss from './codeforest/NativeGoal.css?inline';
import filmCss from './codeforest/liquidFilm.css?inline';
import editorCss from './codeforest/editor.css?inline';

export type WorkbenchOptions = NativeContext & {
  host?: WorkspaceHost;
  repositoryId: string;
  apiBase?: string;
};

export function mountCodeForest(element:HTMLElement, initial:WorkbenchOptions) {
  const shadow=element.shadowRoot??element.attachShadow({mode:'open'});
  const style=document.createElement('style');
  style.textContent=[appCss,navigationCss,goalCss,filmCss,editorCss].join('\n');
  const container=document.createElement('div');
  container.id='root';
  shadow.replaceChildren(style,container);
  const root:Root=createRoot(container);
  function update(options:WorkbenchOptions) {
    if(options.host){
      if(!options.host.repositories.some(repository=>repository.id===options.repositoryId))
        throw new Error('Repository is not available in this workspace.');
      bindWorkspaceHost(options.host,options.repositoryId);
    }else{
      clearWorkspaceHost();
      bindWorkspace(options.repositoryId);
    }
    if(options.apiBase)window.__CODEFOREST_API_BASE__=options.apiBase.replace(/\/$/,'');
    else if(!options.host)delete window.__CODEFOREST_API_BASE__;
    const {host:_,repositoryId,apiBase:__,...context}=options;
    root.render(<CodeForestApp key={repositoryId} {...context}/>);
  }
  update(initial);
  return {update,dispose(){root.unmount();shadow.replaceChildren();}};
}
