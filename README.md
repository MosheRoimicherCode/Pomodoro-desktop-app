# Meandro

Aplicativo de estudo para Windows x64. O Pomodoro conduz o foco e a pausa, e um desenho aparece à medida que o bloco avança.

Abra o pacote de instalação ou extraia a edição portátil inteira antes de abrir `Meandro.exe`. O pacote portátil precisa manter as DLLs e a pasta `web` ao lado do executável. O aplicativo usa o Microsoft Edge WebView2 Runtime.

Digite uma intenção, se quiser, e clique em **Iniciar foco**. O próximo foco começa quando você confirmar. Use **Histórico** para ver médias, blocos e salvar o desenho de um bloco completo em PNG. O atalho padrão para registrar uma distração é **Ctrl+Espaço**. O modo mini mantém a janela no topo.

Estudo, avaliações, preferências e atalhos de pastas ficam no computador. O timer e os sons funcionam offline. O botão Spotify abre um aplicativo ou site externo.

## Código e verificação

Execute `npm test` para testar o motor do timer e os cálculos. Execute `npm run build` para preparar os arquivos da interface. Em seguida, use `windows/build.ps1` em Windows x64 com o SDK WebView2 disponível. O script lista o caminho do executável gerado.

A interface usa módulos JavaScript, CSS e Canvas. A janela Windows usa WinForms com WebView2 e persiste o estado em SQLite. Chuva, café e floresta são texturas sintetizadas. Os PNGs são exportados sob demanda a partir da semente guardada no bloco.

<img width="785" height="569" alt="pomodoro" src="https://github.com/user-attachments/assets/042ed6ed-5044-434e-8cb3-cb8fbffbb600" />
<img width="785" height="569" alt="pomodoro2" src="https://github.com/user-attachments/assets/22983ded-7fae-438d-bac8-4aa125ffd8ad" />
