import React, { Fragment, useMemo } from 'react'
import parser from  'html-react-parser'

import { connect } from "react-redux";
import { isShareMode } from '../../common/share';
import { selectTime, selectSubtitle, getSubtitleAtTime, getFontConfig, getSyncConfig, getSubtitleSyncAtTime } from '../../redux/selectors';

// On a share link (opened mostly on phones, with no way to change the size there) the subtitles
// follow the screen's size instead of the fixed default — see --share-sub-size in ShareView.css.
// The size setting (quick menu, Settings) still scales it: 40 is the default.
const shareFontSize = (size) => `calc(var(--share-sub-size, 40px) * ${(Number(size) || 40) / 40})`;

let style = {
    color: 'white',
    fontSize: '20pt',
    backgroundColor: 'rgba(0,0,0,0.7)',
};

function VideoSRT({ subtitle, subtitleDelay, subtitleSlope, time, fontSize, fontTransparency, fontColor }) {

    const style1 = useMemo(() => {
        return {
            ...style,
            backgroundColor: 'rgba(0,0,0,'+ fontTransparency +')',
            fontSize : isShareMode() ? shareFontSize(fontSize) : fontSize + 'px',
            color: fontColor || 'white',
        }
    }, [fontTransparency, fontSize, fontColor]);

    const style2 = useMemo(() => {
        return {
            ...style,
            backgroundColor: 'rgba(128,0,0,'+ fontTransparency +')',
            fontSize : isShareMode() ? shareFontSize(fontSize) : fontSize + 'px'
        }
    }, [fontTransparency, fontSize]);
    return (
        <Fragment>
            <div style={style1}>
                {parser(getSubtitleAtTime((time - subtitleDelay) / subtitleSlope).join('\n'))}
            </div>
            <div style={style2}>
                {parser(getSubtitleSyncAtTime(time).join('\n'))}
            </div>
        </Fragment>
    )
}


const mapStateToProps = state => {
    const subtitle = selectSubtitle(state);
    const time = selectTime(state);
    const fontSize = getFontConfig(state).size;
    const fontTransparency = getFontConfig(state).transparency;
    const fontColor = getFontConfig(state).color;
    const subtitleDelay = getSyncConfig(state).subtitleDelay;
    const subtitleSlope = getSyncConfig(state).subtitleSlope;
    return { subtitle, time, fontSize, fontTransparency, fontColor, subtitleDelay, subtitleSlope };
  };

export default connect(mapStateToProps)(VideoSRT);